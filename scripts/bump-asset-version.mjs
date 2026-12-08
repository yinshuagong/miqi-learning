#!/usr/bin/env node
/**
 * 资源版本号批量更新
 *
 * 为什么需要：nginx 对 .css/.js 设了 `expires 7d; Cache-Control: immutable`，
 * 浏览器在 7 天内不会回源。项目的做法是给资源 URL 加 `?v=YYYYMMDD` 手动击穿缓存，
 * 但 13 个 HTML 里手写的版本号长期漏更新——例如 helpers.js 改过多次却全站无版本号，
 * daily-practice.js 停在 ?v=20260814，导致「改完用户看不到」。
 *
 * 用法：
 *   node scripts/bump-asset-version.mjs            # 用当天日期，如 20261208
 *   node scripts/bump-asset-version.mjs 20261208b  # 指定后缀，便于同一天多次部署
 *   node scripts/bump-asset-version.mjs --dry-run  # 只打印不写盘
 *
 * 规则：
 *   - 只处理本地相对路径（不含 http:// https:// // ），外部 CDN 不动
 *   - 已带 ?v= 的替换版本值；不带的新增
 *   - 保留其他查询参数（如 ?v=1&x=2 里的 x）
 *   - 结束时同步 sw.js 的 CACHE 名，让旧缓存整体失效
 */
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const FRONTEND = join(ROOT, 'frontend');

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const customStamp = args.find((a) => !a.startsWith('--'));

function todayStamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
}

const STAMP = customStamp || todayStamp();

/** 递归收集 .html 文件 */
function collectHtml(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (name === 'node_modules' || name === '.git' || name === '_demo') continue;
      out.push(...collectHtml(full));
    } else if (name.endsWith('.html')) {
      // demo.html 是早期功能演示页，不属于应用本体，不参与版本号维护
      if (name === 'demo.html') continue;
      out.push(full);
    }
  }
  return out;
}

const isLocalAsset = (url) => {
  if (!url) return false;
  if (/^(https?:)?\/\//i.test(url)) return false;
  if (/^(data|blob|mailto|tel):/i.test(url)) return false;
  if (url.startsWith('#')) return false;
  return /\.(css|js)(\?|#|$)/i.test(url);
};

/** 给单个 URL 打上版本号，保留 hash 与其余查询参数 */
function withVersion(url) {
  const [beforeHash, hash = ''] = url.split('#');
  const [path, query = ''] = beforeHash.split('?');
  const params = query
    ? query.split('&').filter((kv) => kv && !kv.startsWith('v='))
    : [];
  params.push(`v=${STAMP}`);
  return `${path}?${params.join('&')}${hash ? `#${hash}` : ''}`;
}

// 匹配 <link ... href="x.css"> 与 <script ... src="x.js">
const ATTR_RE = /(<(?:link|script)\b[^>]*?\b(?:href|src)\s*=\s*["'])([^"']+)(["'])/gi;

let totalFiles = 0;
let totalRefs = 0;
const changed = [];

for (const file of collectHtml(FRONTEND)) {
  const original = readFileSync(file, 'utf8');
  let refs = 0;

  const updated = original.replace(ATTR_RE, (match, pre, url, post) => {
    if (!isLocalAsset(url)) return match;
    const next = withVersion(url);
    if (next === url) return match;
    refs += 1;
    return `${pre}${next}${post}`;
  });

  totalFiles += 1;
  if (refs > 0 && updated !== original) {
    totalRefs += refs;
    changed.push(`${relative(ROOT, file)}  (${refs} 处)`);
    if (!dryRun) writeFileSync(file, updated, 'utf8');
  }
}

// 同步 Service Worker 的缓存名：不升版本的话，旧 SW 仍会把旧文件喂给用户
const swPath = join(FRONTEND, 'sw.js');
const swSrc = readFileSync(swPath, 'utf8');
const swMatch = swSrc.match(/const CACHE = 'miqi-v(\d+)'/);
let swMsg = '未改动';
if (swMatch) {
  const nextV = `miqi-v${Number(swMatch[1]) + 1}`;
  const nextSw = swSrc.replace(/const CACHE = 'miqi-v\d+'/, `const CACHE = '${nextV}'`);
  swMsg = `${swMatch[0]} → ${nextV}`;
  if (!dryRun) writeFileSync(swPath, nextSw, 'utf8');
}

console.log(`${dryRun ? '[dry-run] ' : ''}版本号：${STAMP}`);
console.log(`扫描 HTML：${totalFiles} 个，更新引用：${totalRefs} 处`);
for (const line of changed) console.log(`  · ${line}`);
console.log(`Service Worker 缓存名：${swMsg}`);

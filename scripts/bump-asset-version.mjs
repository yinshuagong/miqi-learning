#!/usr/bin/env node
/**
 * 资源版本号批量更新
 *
 * 为什么需要：nginx 对 .css/.js 设了 `expires 7d; Cache-Control: immutable`，
 * 浏览器在 7 天内不会回源。项目的做法是给资源 URL 加 `?v=YYYYMMDD` 手动击穿缓存，
 * 但 13 个 HTML 里手写的版本号长期漏更新——例如 helpers.js 改过多次却全站无版本号，
 * daily-practice.js 停在 ?v=20260814，导致「改完用户看不到」。
 *
 * 为什么不是「按日期」：同一天多次部署拿到的是同一个版本号，
 * 上午访问过的用户在 7 天内都不会回源，当天下午的修复对他等于没上线。
 * 所以默认按**文件内容哈希**取版本：内容没变就不动 URL（避免无意义 diff），
 * 内容一变 URL 必变，不依赖任何人记得加后缀。
 *
 * 用法：
 *   node scripts/bump-asset-version.mjs            # 按文件内容哈希
 *   node scripts/bump-asset-version.mjs 20261208b  # 强制指定统一版本号（应急）
 *   node scripts/bump-asset-version.mjs --dry-run  # 只打印不写盘
 *
 * 规则：
 *   - 只处理本地相对路径（不含 http:// https:// // ），外部 CDN 不动
 *   - 已带 ?v= 的替换版本值；不带的新增
 *   - 保留其他查询参数（如 ?v=1&x=2 里的 x）
 *   - 有引用实际变化时才递增 sw.js 的 CACHE 名，避免每次空跑都产生 diff
 */
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname, relative, resolve } from 'node:path';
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

/** 资源内容的短哈希，同一文件多次运行结果稳定 */
const hashCache = new Map();
function contentHash(absPath, fallback) {
  if (hashCache.has(absPath)) return hashCache.get(absPath);
  let value = fallback;
  if (existsSync(absPath)) {
    value = createHash('sha1').update(readFileSync(absPath)).digest('hex').slice(0, 10);
  }
  hashCache.set(absPath, value);
  return value;
}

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
function withVersion(url, htmlDir) {
  const [beforeHash, hash = ''] = url.split('#');
  const [path, query = ''] = beforeHash.split('?');
  const params = query
    ? query.split('&').filter((kv) => kv && !kv.startsWith('v='))
    : [];
  const version = customStamp || contentHash(resolve(htmlDir, path), STAMP);
  params.push(`v=${version}`);
  return `${path}?${params.join('&')}${hash ? `#${hash}` : ''}`;
}

// 匹配 <link ... href="x.css"> 与 <script ... src="x.js">
const ATTR_RE = /(<(?:link|script)\b[^>]*?\b(?:href|src)\s*=\s*["'])([^"']+)(["'])/gi;

let totalFiles = 0;
let totalRefs = 0;
const changed = [];

for (const file of collectHtml(FRONTEND)) {
  const original = readFileSync(file, 'utf8');
  const htmlDir = dirname(file);
  let refs = 0;

  const updated = original.replace(ATTR_RE, (match, pre, url, post) => {
    if (!isLocalAsset(url)) return match;
    const next = withVersion(url, htmlDir);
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
// 只有引用真的变了才递增，否则脚本每次空跑都会留下一个无意义的 diff
const swPath = join(FRONTEND, 'sw.js');
const swSrc = readFileSync(swPath, 'utf8');
const swMatch = swSrc.match(/const CACHE = 'miqi-v(\d+)'/);
let swMsg = totalRefs > 0 ? '未找到 CACHE 定义' : '引用未变，保持不动';
if (swMatch && totalRefs > 0) {
  const nextV = `miqi-v${Number(swMatch[1]) + 1}`;
  const nextSw = swSrc.replace(/const CACHE = 'miqi-v\d+'/, `const CACHE = '${nextV}'`);
  swMsg = `${swMatch[0]} → ${nextV}`;
  if (!dryRun) writeFileSync(swPath, nextSw, 'utf8');
}

console.log(`${dryRun ? '[dry-run] ' : ''}版本策略：${customStamp ? `固定 ${STAMP}` : '文件内容哈希'}`);
console.log(`扫描 HTML：${totalFiles} 个，更新引用：${totalRefs} 处`);
for (const line of changed) console.log(`  · ${line}`);
console.log(`Service Worker 缓存名：${swMsg}`);

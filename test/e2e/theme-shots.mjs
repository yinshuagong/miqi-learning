/**
 * 主题改造的像素对比工具
 *
 * 为什么需要：D1 是改两套主题的 CSS，而 12-05 已经出过一次
 * 「断言全绿但布局完全错」（周格子竖排）的事故——css 断言只能证明
 * 某个属性还在，证明不了整体没变。这里用真实渲染的截图做前后对比。
 *
 * 用法：
 *   node test/e2e/theme-shots.mjs baseline   # 改造前拍一遍，落到 _shots/before
 *   node test/e2e/theme-shots.mjs verify     # 改造后再拍，逐字节比对，不一致就报错
 *
 * 说明：
 *   - 儿童端页面走 theme-quest，家长端页面走 theme-flat（theme.js 按角色注入）
 *   - 接口全部 mock，保证两次渲染的数据完全一致
 *   - 同一浏览器同一 DPI 下，相同 CSS 的截图是逐字节稳定的，因此直接比字节；
 *     只要有一条像素不同就说明视觉变了
 */
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHOT_DIR = join(ROOT, 'frontend', '_demo', 'shots', 'd1');
const BASE = process.env.UI_BASE_URL || 'http://127.0.0.1:3004/';

const PAGES = [
  ['/pages/daily-practice.html', 'child'],
  ['/pages/tasks.html', 'child'],
  ['/pages/habits.html', 'child'],
  ['/pages/pet.html', 'child'],
  ['/pages/points.html', 'child'],
  ['/pages/wrong-questions.html', 'child'],
  ['/pages/review.html', 'parent'],
  ['/pages/parent-dashboard.html', 'parent'],
  ['/pages/reminders.html', 'parent'],
  ['/pages/question-manage.html', 'parent'],
  ['/pages/points-deduct.html', 'parent'],
];
// 可通过 SHOT_WIDTHS=390,620,1280 覆盖，D2 断点统一需要多档验证
const WIDTHS = (process.env.SHOT_WIDTHS || '390,1280').split(',').map(Number);

const WEEK = [
  { weekday: 2, approved: 1, pending: 0 }, { weekday: 3, approved: 1, pending: 0 },
  { weekday: 4, approved: 0, pending: 1 }, { weekday: 5, approved: 0, pending: 0, is_today: true },
  { weekday: 6, approved: 0, pending: 0, is_future: true }, { weekday: 0, approved: 0, pending: 0, is_future: true },
  { weekday: 1, approved: 0, pending: 0, is_future: true },
];

const API = {
  tasks: [
    { id: 1, title: '整理书包和书桌', category: 'study', points: 5, daily_limit: 1, repeat_type: 'daily', today_count: 0, pending_count: 1, week: WEEK, pending_records: [{ id: 9, created_at: '2026-12-08T11:20:00Z' }] },
    { id: 2, title: '读一本绘本', category: 'read', points: 8, daily_limit: 1, repeat_type: 'daily', today_count: 1, pending_count: 0, week: WEEK },
  ],
  habits: [
    { id: 1, name: '每天练琴 20 分钟', icon: '🎹', points: 5, category: 'study', daily_limit: 1, today_status: 'pending', streak: 3, week: WEEK, pending_records: [{ id: 11, created_at: '2026-12-08T12:10:00Z' }] },
    { id: 2, name: '早睡早起', icon: '🌙', points: 3, category: 'life', daily_limit: 1, today_status: 'none', streak: 7, week: WEEK },
  ],
  reviews: [
    { id: 1, kind: 'task', name: '整理书包', child_name: '米奇', child_id: 2, points: 5, status: 'pending', created_at: '2026-12-08T10:00:00Z' },
    { id: 2, kind: 'habit', name: '练琴', child_name: '米奇', child_id: 2, points: 5, status: 'pending', created_at: '2026-12-08T09:00:00Z' },
  ],
  children: [{ id: 2, nickname: '米奇', name: '米奇', grade: 2, points: 120, bind_code: 'ABC123' }],
  questions: [], topics: [], records: [], entries: [], notifications: [], logs: [],
  total_points: 120,
  report: { study_time: 25, question_count: 12, correct_rate: 88, points: 9, total_points: 129 },
};

function apiFor(path) {
  if (path.endsWith('/auth/children')) return { children: API.children };
  if (path.endsWith('/auth/me')) return { user: { id: 1, nickname: '测试', role: 'child', points: 120 } };
  if (path.endsWith('/reviews')) return { reviews: API.reviews, total: 2, pending: 2 };
  if (path.endsWith('/points/deduct-records')) return { records: [] };
  if (path.endsWith('/points/ledger')) return { entries: [], total_points: 120 };
  if (path.endsWith('/notifications/unread-count')) return { count: 2 };
  if (path.endsWith('/notifications')) return { notifications: [] };
  if (path.includes('/reports/daily')) return { report: API.report };
  if (path.includes('/reports/weekly')) return { report: { points_summary: { total: 9, by_source: {} }, daily_stats: [] } };
  if (path.endsWith('/tasks')) return { tasks: API.tasks };
  if (path.endsWith('/habits')) return { habits: API.habits };
  if (path.endsWith('/questions/topics')) return { topics: [] };
  if (path.endsWith('/questions')) return { questions: [], total: 0 };
  if (path.endsWith('/audit-logs')) return { logs: [] };
  return {};
}

async function shoot(browser, path, role, width, outFile) {
  // 返回截图 buffer；outFile 为 null 时只拍不落盘（用于差异重拍）
  const ctx = await browser.newContext({
    viewport: { width, height: 900 }, isMobile: width < 700, hasTouch: width < 700,
    serviceWorkers: 'block', deviceScaleFactor: 1,
  });
  const page = await ctx.newPage();
  await page.addInitScript((r) => {
    // 固定时间：待审核记录的时间显示为「N 小时前」，不固定会随真实时间漂移
    const FIXED_NOW = new Date('2026-12-08T22:00:00+08:00').getTime();
    const RealDate = Date;
    class FixedDate extends RealDate {
      constructor(...args) {
        if (args.length === 0) super(FIXED_NOW);
        else super(...args);
      }
      static now() { return FIXED_NOW; }
    }
    window.Date = FixedDate;

    // 固定随机数：宠物页的配色是随机的，不固定会导致截图每次不同
    let seed = 20261208;
    Math.random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    localStorage.setItem('miqi_token', 'x');
    localStorage.setItem('miqi_user', JSON.stringify({ id: 1, username: 'u', nickname: r === 'child' ? '米奇' : '妈妈', role: r, points: 120 }));
  }, role);
  await page.route('**/api/**', async (route) => {
    const p = new URL(route.request().url()).pathname;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(apiFor(p)) });
  });
  await page.goto(BASE.replace(/\/$/, '') + path, { waitUntil: 'networkidle' });
  // 固定动画与时间：避免骨架屏闪烁、时钟文案造成的非确定性
  await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
  await page.waitForTimeout(350);
  // toast 有自己的存活时间，若正好落在截图窗口里会造成「同一份 CSS 两次截图不同」
  await page.waitForFunction(() => !document.querySelector('.toast'), null, { timeout: 5000 }).catch(() => {});
  const buffer = await page.screenshot({ fullPage: true });
  if (outFile) writeFileSync(outFile, buffer);
  await ctx.close();
  return buffer;
}

const mode = process.argv[2] || 'baseline';
const dir = join(SHOT_DIR, mode === 'baseline' ? 'before' : 'after');
if (mode === 'baseline' && existsSync(dir)) rmSync(dir, { recursive: true });
mkdirSync(dir, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const results = [];
for (const [path, role] of PAGES) {
  for (const width of WIDTHS) {
    const name = `${path.split('/').pop().replace('.html', '')}-${width}.png`;
    const out = join(dir, name);
    const buffer = await shoot(browser, path, role, width, null);
    writeFileSync(out, buffer);
    if (mode === 'verify') {
      const before = join(SHOT_DIR, 'before', name);
      if (!existsSync(before)) { results.push(`SKIP ${name}（无基线）`); continue; }
      const a = readFileSync(before);
      if (a.equals(buffer)) { results.push(`SAME ${name}`); continue; }
      // 首次不一致就重拍一次：toast、骨架屏、图表动画都可能让同一份 CSS 两次渲染不同
      const retry = await shoot(browser, path, role, width, null);
      if (a.equals(retry)) {
        writeFileSync(out, retry);
        results.push(`FLAKY ${name}（首拍不一致，重拍一致）`);
      } else {
        results.push(`DIFF ${name}（${a.length}B → ${buffer.length}B）`);
      }
    } else {
      results.push(`BASE ${name}`);
    }
  }
}
await browser.close();

console.log(results.join('\n'));
const diff = results.filter((r) => r.startsWith('DIFF')).length;
console.log(`\n${mode === 'verify' ? `差异 ${diff} 张 / 共 ${results.length} 张` : `已生成 ${results.length} 张基线`}`);
process.exit(mode === 'verify' && diff > 0 ? 1 : 0);

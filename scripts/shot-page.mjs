/**
 * 单页截图：给不进主题回归集里的页面（协议页、登录页）做前后对比用。
 *
 * 用法：node scripts/shot-page.mjs <urlPath> <outFile> [width]
 *   node scripts/shot-page.mjs /pages/agreement.html _demo/shots/a-before.png 390
 *
 * 与 theme-shots.mjs 一样固定时间与随机数，保证同一份 CSS 两次截图逐字节一致。
 */
import { chromium } from 'playwright-core';

const [, , urlPath, outFile, widthArg] = process.argv;
if (!urlPath || !outFile) {
  console.error('用法：node scripts/shot-page.mjs <urlPath> <outFile> [width]');
  process.exit(1);
}
const width = Number(widthArg) || 390;
// Git Bash 会把以 / 开头的参数当成路径改写，这里统一补前导斜杠，
// 调用时传 pages/agreement.html 即可
const safePath = urlPath.startsWith('/') ? urlPath : `/${urlPath}`;
const base = (process.env.UI_BASE_URL || 'http://127.0.0.1:3004').replace(/\/$/, '');

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext({
  viewport: { width, height: 900 },
  isMobile: width < 700,
  hasTouch: width < 700,
  serviceWorkers: 'block',
  deviceScaleFactor: 1,
});
const page = await context.newPage();
await page.addInitScript(() => {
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
  let seed = 20261208;
  Math.random = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
});
await page.route('**/api/**', (route) => route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
await page.goto(base + safePath, { waitUntil: 'networkidle' });
await page.addStyleTag({ content: '*,*::before,*::after{animation:none!important;transition:none!important}' });
await page.waitForTimeout(300);
await page.screenshot({ path: outFile, fullPage: true });
await browser.close();
console.log('已保存', outFile);

// 综合侦察 v2：登录页404 + 错题按钮 + 家长页交互
import { startBrowser, stopBrowser, BASE_URL, browser } from './helpers.mjs';

await startBrowser();
const page = await browser.newPage();

// 1. 登录页所有响应
const resps = [];
page.on('response', (r) => resps.push(`${r.status()} ${r.url().replace('http://localhost:3000', '')}`));
await page.goto(BASE_URL, { waitUntil: 'networkidle' });
console.log('=== 登录页所有响应 ===');
console.log(resps.join('\n'));

// 2. 错题卡片结构（child）
await page.fill('#loginUsername', 'child1_test');
await page.fill('#loginPassword', '123456');
await page.click('#loginBtn');
await page.waitForTimeout(2000);
await page.goto(BASE_URL + 'pages/wrong-questions.html', { waitUntil: 'networkidle' });
await page.waitForTimeout(1500);
const wqHtml = await page.evaluate(() => {
  const cards = document.querySelectorAll('.wq-card');
  return Array.from(cards).map((c) => c.innerHTML.slice(0, 500));
});
console.log('=== 错题卡片 HTML (前1张) ===');
console.log(wqHtml[0] || '无卡片');

// 3. 家长页交互元素
await page.goto(BASE_URL, { waitUntil: 'networkidle' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle' });
await page.fill('#loginUsername', 'parent_test');
await page.fill('#loginPassword', '123456');
await page.click('#loginBtn');
await page.waitForTimeout(2500);
const parentEls = await page.evaluate(() => {
  const els = Array.from(document.querySelectorAll('*')).filter((el) => {
    const t = (el.textContent || '').trim();
    return t && t.length < 30 && (t.includes('详情') || t.includes('查看') || t.includes('报告') || el.className.toString().includes('child'));
  });
  return els.slice(0, 15).map((el) => (el.tagName + ' .' + (el.className || '').toString().slice(0, 30) + ' : ' + (el.textContent || '').trim().slice(0, 20)));
});
console.log('=== 家长页 详情/查看/child 元素 ===');
console.log(parentEls.join('\n') || '无');

await stopBrowser();

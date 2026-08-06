// UI 侦察：抓取各页面按钮/操作元素的实际文案
import { startBrowser, stopBrowser, BASE_URL, browser } from './helpers.mjs';

await startBrowser();
const page = await browser.newPage();

await page.goto(BASE_URL, { waitUntil: 'networkidle' });
await page.fill('#loginUsername', 'child1_test');
await page.fill('#loginPassword', '123456');
await page.click('#loginBtn');
await page.waitForTimeout(2000);

const pages = ['tasks.html', 'habits.html', 'wrong-questions.html', 'pet.html'];
for (const p of pages) {
  await page.goto(BASE_URL + 'pages/' + p, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  const buttons = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('button, .btn, [class*=btn], [onclick], a[href="#"]'));
    return btns.map((b) => (b.textContent || b.getAttribute('onclick') || b.className).trim().replace(/\s+/g, ' ').slice(0, 30)).filter((t) => t);
  });
  console.log(`=== ${p} 按钮 ===`);
  console.log(JSON.stringify(buttons.slice(0, 25)));
}

// 家长页
await page.goto(BASE_URL, { waitUntil: 'networkidle' });
await page.fill('#loginUsername', 'parent_test');
await page.fill('#loginPassword', '123456');
await page.click('#loginBtn');
await page.waitForTimeout(2500);
const parentBtns = await page.evaluate(() => {
  const els = Array.from(document.querySelectorAll('button, .btn, [class*=btn], [class*=child], [class*=detail], [onclick]'));
  return els.map((b) => (b.textContent || b.getAttribute('onclick') || b.className).trim().replace(/\s+/g, ' ').slice(0, 40)).filter((t) => t);
});
console.log('=== parent-dashboard 元素 ===');
console.log(JSON.stringify(parentBtns.slice(0, 30)));

await stopBrowser();

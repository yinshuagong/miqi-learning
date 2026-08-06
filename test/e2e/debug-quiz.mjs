// 调试：单选题点击后 submitBtn 状态
import { startBrowser, stopBrowser, BASE_URL, browser } from './helpers.mjs';

await startBrowser();
const page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });

await page.goto(BASE_URL, { waitUntil: 'networkidle' });
await page.evaluate(() => localStorage.clear());
await page.reload({ waitUntil: 'networkidle' });
await page.fill('#loginUsername', 'child1_test');
await page.fill('#loginPassword', '123456');
await page.click('#loginBtn');
await page.waitForTimeout(2000);

await page.click('.subject-card:first-of-type');
await page.waitForTimeout(500);
await page.click('.difficulty-card:first-of-type');
await page.waitForTimeout(2500);

const qText = await page.textContent('.quiz-question').catch(() => '(无)');
const qType = await page.evaluate(() => {
  const tag = document.querySelector('.quiz-type-tag');
  return tag ? tag.textContent : '(无)';
});
console.log('题目:', qText.trim().slice(0, 40));
console.log('题型:', qType);

// 点击选项
const before = await page.evaluate(() => {
  const btn = document.getElementById('submitBtn');
  return { disabled: btn ? btn.disabled : 'no-btn', count: document.querySelectorAll('.quiz-option').length };
});
console.log('点击前 submitBtn:', JSON.stringify(before));

const clicked = await page.evaluate(() => {
  const opt = document.querySelector('.quiz-option');
  if (!opt) return '无选项';
  opt.click();
  return '已点击: ' + opt.dataset.answer + ' | ' + opt.textContent.trim().slice(0, 15);
});
console.log(clicked);
await page.waitForTimeout(500);
const after = await page.evaluate(() => {
  const btn = document.getElementById('submitBtn');
  const sel = document.querySelector('.quiz-option.selected');
  return {
    disabled: btn ? btn.disabled : 'no-btn',
    selected: sel ? sel.dataset.answer : '(无选中)',
  };
});
console.log('点击后 submitBtn:', JSON.stringify(after));
console.log('页面错误:', errs.slice(0, 3).join(' | ') || '无');

await stopBrowser();

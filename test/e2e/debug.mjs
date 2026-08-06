// 调试脚本 v3：定位 404 + 点击科目后的 DOM 状态
import { startBrowser, stopBrowser, BASE_URL, browser } from './helpers.mjs';

await startBrowser();
const page = await browser.newPage();

const res404 = [];
const errors = [];
page.on('response', (res) => { if (res.status() >= 400) res404.push(`${res.status()} ${res.request().method()} ${res.url()}`); });
page.on('pageerror', (err) => errors.push(err.message));
page.on('console', (msg) => { if (msg.type() === 'error') errors.push('[console] ' + msg.text()); });

await page.goto(BASE_URL, { waitUntil: 'networkidle' });
await page.fill('#loginUsername', 'child1_test');
await page.fill('#loginPassword', '123456');
await page.click('#loginBtn');
await page.waitForTimeout(2500);

console.log('=== 所有 4xx/5xx 响应 ===');
console.log(res404.join('\n') || '无');
console.log('=== 所有错误 ===');
console.log(errors.join('\n') || '无');

// 点击语文科目卡片
const clicked = await page.evaluate(() => {
  const card = document.querySelector('.subject-card');
  if (!card) return '未找到科目卡片';
  card.click();
  return '已点击: ' + card.textContent.trim().replace(/\s+/g, ' ').slice(0, 20);
});
console.log('===', clicked);

await page.waitForTimeout(2000);

// 检查各 stage 显示状态
const stages = await page.evaluate(() => {
  const get = (id) => {
    const el = document.getElementById(id);
    return el ? (el.classList.contains('hidden') ? 'hidden' : 'visible') : '不存在';
  };
  return {
    stageSubject: get('stageSubject'),
    stageDifficulty: get('stageDifficulty'),
    stageQuiz: get('stageQuiz'),
  };
});
console.log('=== 阶段状态 ===', JSON.stringify(stages));

// 页面可见文本
const text = await page.evaluate(() => document.body.innerText.slice(0, 500));
console.log('=== 页面文本 ===');
console.log(text);

await stopBrowser();

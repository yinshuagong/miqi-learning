// 验证：家长切换儿童模式
import { startBrowser, stopBrowser, BASE_URL, browser } from './helpers.mjs';

await startBrowser();
const page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });

// 家长登录
await page.goto(BASE_URL, { waitUntil: 'networkidle' });
await page.fill('#loginUsername', 'parent_test');
await page.fill('#loginPassword', '123456');
await page.click('#loginBtn');
await page.waitForTimeout(2500);
console.log('1. 家长登录 →', page.url());

// 点击切换儿童模式按钮
const btnExists = await page.locator('#btnSwitchMode').count();
console.log('2. 切换按钮存在:', btnExists > 0);
if (btnExists) {
  await page.click('#btnSwitchMode');
  await page.waitForTimeout(800);
  // 弹窗选择儿童
  const childBtns = page.locator('#childOptions button');
  console.log('3. 弹窗儿童选项数:', await childBtns.count());
  if (await childBtns.count() > 0) {
    const name = (await childBtns.first().textContent()).trim();
    await childBtns.first().click();
    await page.waitForTimeout(2500);
    console.log('4. 切换到:', name, '→ URL:', page.url());
    // 检查 localStorage 里的用户
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('miqi_user') || '{}'));
    console.log('5. localStorage 用户:', stored.username, '| role:', stored.role);
    // 儿童页是否正常（无 JS 错误）
    console.log('6. 页面错误:', errs.slice(0, 3).join(' | ') || '无');
    // 页面是否有每日一练内容
    const hasContent = await page.evaluate(() => {
      const t = document.body.innerText;
      return t.includes('选择今天要练习的科目') || t.includes('每日一练');
    });
    console.log('7. 儿童页正常加载:', hasContent);
  }
}

await stopBrowser();

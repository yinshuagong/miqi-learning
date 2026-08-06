// 01 登录/注册测试
import { BASE_URL, openPage, login, urlOf, record } from './helpers.mjs';

export default async function testAuth() {
  // 1. 登录页加载，无 JS 错误
  const { page, errors } = await openPage(BASE_URL);
  record('登录页加载无 JS 错误', errors.length === 0, errors.join('; ').slice(0, 120));

  // 2. 家长账号登录
  await login(page, 'parent_test', '123456');
  const url1 = urlOf(page);
  record('家长登录并跳转家长总览', url1.includes('parent-dashboard'), url1);
  await page.close();

  // 3. 儿童账号登录
  const { page: p2, errors: e2 } = await openPage(BASE_URL);
  await login(p2, 'child1_test', '123456');
  const url2 = urlOf(p2);
  record('儿童登录并跳转每日一练', url2.includes('daily-practice'), url2);
  record('儿童登录页无 JS 错误', e2.length === 0, e2.join('; ').slice(0, 120));
  await p2.close();

  // 4. 错误密码提示
  const { page: p3 } = await openPage(BASE_URL);
  await login(p3, 'child1_test', 'wrongpass');
  const toastText = await p3.evaluate(() => {
    const t = document.querySelector('.toast, #toast');
    return t ? t.textContent : '';
  });
  record('错误密码显示错误提示', toastText.length > 0, toastText.slice(0, 60));
  await p3.close();

  // 5. 注册流程（随机用户名避免重复注册冲突）
  const { page: p4 } = await openPage(BASE_URL);
  await p4.click('#tabRegister');
  await p4.waitForTimeout(500);
  const uname = 'e2e_' + Date.now().toString(36);
  await p4.fill('#regUsername', uname);
  await p4.fill('#regNickname', 'E2E测试');
  await p4.fill('#regPassword', '123456');
  await p4.click('#registerBtn');
  await p4.waitForTimeout(1500);
  const regSuccess = await p4.evaluate(() => {
    const t = document.querySelector('.toast, #toast');
    return t ? t.textContent : '';
  });
  record('注册新账号成功提示', regSuccess.includes('注册成功'), regSuccess.slice(0, 60));
  await p4.close();
}

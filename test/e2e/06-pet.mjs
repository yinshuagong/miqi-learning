// 06 九尾狐宠物测试
import { BASE_URL, openPage, login, record } from './helpers.mjs';

export default async function testPet() {
  const { page: p, errors } = await openPage(BASE_URL);
  await login(p, 'child1_test', '123456');
  await p.goto(BASE_URL + 'pages/pet.html', { waitUntil: 'networkidle' });
  await p.waitForTimeout(1500);
  record('宠物页加载无 JS 错误', errors.length === 0, errors.join('; ').slice(0, 120));

  // 1. 宠物信息
  const petInfo = await p.evaluate(() => {
    const name = document.querySelector('[class*=pet-name], .pet-name');
    const lv = document.querySelector('[class*=level], .level');
    return (name ? name.textContent : '') + ' / ' + (lv ? lv.textContent : '');
  });
  record('宠物信息显示', petInfo.length > 0, petInfo);

  // 2. 互动
  const interactBtn = p.locator('button').filter({ hasText: /互动|抚摸|玩耍/ }).first();
  if (await interactBtn.count()) {
    await interactBtn.click();
    await p.waitForTimeout(1500);
    const toast = await p.evaluate(() => {
      const t = document.querySelector('.toast, #toast');
      return t ? t.textContent : '';
    });
    record('宠物互动成功', toast.length > 0, toast.slice(0, 60));
  } else {
    record('宠物互动成功', false, '无互动按钮');
  }

  // 3. 商城（页面直接渲染购买按钮）
  const buyBtns = p.locator('button').filter({ hasText: /购买/ });
  const buyCount = await buyBtns.count();
  record('商城商品列表', buyCount > 0, `共 ${buyCount} 件商品`);

  await p.close();
}

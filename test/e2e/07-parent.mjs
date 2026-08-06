// 07 家长总览测试
import { BASE_URL, openPage, login, record } from './helpers.mjs';

export default async function testParentDashboard() {
  const { page: p, errors } = await openPage(BASE_URL);
  await login(p, 'parent_test', '123456');
  await p.waitForTimeout(1500);
  record('家长总览页加载无 JS 错误', errors.length === 0, errors.join('; ').slice(0, 120));

  // 1. 孩子列表
  const childCount = await p.evaluate(() => {
    const items = document.querySelectorAll('[class*=child], .child-card');
    return items.length;
  });
  record('孩子列表显示', childCount > 0, `共 ${childCount} 个孩子`);

  // 2. 学习报告/统计
  const reportText = await p.evaluate(() => {
    const el = document.querySelector('[class*=report], [class*=stat], [class*=overview], [class*=dashboard]');
    return el ? el.textContent.trim().slice(0, 80) : '';
  });
  record('学习统计/报告显示', reportText.length > 0, reportText);

  // 3. 点击孩子卡片查看详情（点击 .child-card）
  const childCard = p.locator('.child-card').first();
  const childCount2 = await childCard.count();
  if (childCount2 > 0) {
    await childCard.click();
    await p.waitForTimeout(800);
    record('孩子详情入口可用', true, '点击孩子卡片');
  } else {
    record('孩子详情入口可用', false, '无孩子卡片');
  }

  await p.close();
}

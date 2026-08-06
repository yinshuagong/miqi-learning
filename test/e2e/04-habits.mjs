// 04 习惯养成测试
import { BASE_URL, openPage, login, record } from './helpers.mjs';

export default async function testHabits() {
  const { page: p, errors } = await openPage(BASE_URL);
  await login(p, 'child1_test', '123456');
  await p.goto(BASE_URL + 'pages/habits.html', { waitUntil: 'networkidle' });
  await p.waitForTimeout(1500);
  record('习惯页加载无 JS 错误', errors.length === 0, errors.join('; ').slice(0, 120));

  // 1. 习惯列表加载
  const habitCount = await p.evaluate(() => {
    const items = document.querySelectorAll('.habit-item, [class*=habit-item], .habit-card');
    return items.length;
  });
  record('习惯列表渲染', habitCount > 0, `共 ${habitCount} 个习惯`);

  // 2. 打卡（未打卡状态的按钮 class 为 btn-unchecked）
  const checkBtn = p.locator('.habit-checkin-btn.btn-unchecked').first();
  const btnText = (await checkBtn.count()) ? (await checkBtn.textContent()).trim() : '';
  if (btnText && !(await checkBtn.isDisabled())) {
    await checkBtn.click();
    await p.waitForTimeout(1500);
    const toast = await p.evaluate(() => {
      const t = document.querySelector('.toast, #toast');
      return t ? t.textContent : '';
    });
    const hasPoints = await p.evaluate(() => {
      const pts = document.querySelector('[class*=points], .points');
      return pts ? pts.textContent : '';
    });
    record('习惯打卡成功', toast.length > 0, toast.slice(0, 60));
    record('积分显示更新', hasPoints.length > 0, hasPoints.slice(0, 40));
  } else {
    record('习惯打卡成功', false, '无可用打卡按钮');
  }

  // 3. 统计面板
  const statsVisible = await p.evaluate(() => {
    const s = document.querySelector('[class*=stats], .stat-card, [class*=statistic]');
    return s ? s.textContent.trim().slice(0, 60) : '';
  });
  record('统计面板显示', statsVisible.length > 0, statsVisible);

  await p.close();
}

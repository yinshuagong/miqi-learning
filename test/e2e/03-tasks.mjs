// 03 任务清单测试
import { BASE_URL, openPage, login, record } from './helpers.mjs';

export default async function testTasks() {
  const { page, errors } = await openPage(BASE_URL + 'pages/tasks.html');
  record('任务页直接访问被拦截(未登录)', !errors.length && (await page.url()).includes('index'), '');
  await page.close();

  const { page: p2, errors: e2 } = await openPage(BASE_URL);
  await login(p2, 'child1_test', '123456');
  await p2.goto(BASE_URL + 'pages/tasks.html', { waitUntil: 'networkidle' });
  await p2.waitForTimeout(1500);
  record('任务页加载无 JS 错误', e2.length === 0, e2.join('; ').slice(0, 120));

  // 1. 任务列表加载
  const taskCount = await p2.evaluate(() => {
    const items = document.querySelectorAll('.task-item, [class*=task-item], .task-card');
    return items.length;
  });
  record('任务列表渲染', taskCount > 0, `共 ${taskCount} 条任务`);

  // 2. 完成任务（勾选框机制）
  const checkboxes = p2.locator('.task-checkbox:not(.disabled)');
  const cbCount = await checkboxes.count();
  if (cbCount > 0) {
    await checkboxes.first().click();
    await p2.waitForTimeout(1500);
    const toast = await p2.evaluate(() => {
      const t = document.querySelector('.toast, #toast');
      return t ? t.textContent : '';
    });
    record('完成任务有积分反馈', toast.includes('积分') || toast.includes('完成'), toast.slice(0, 60));
  } else {
    record('完成任务有积分反馈', false, '无可用勾选框（可能今日任务已完成）');
  }

  await p2.close();
}

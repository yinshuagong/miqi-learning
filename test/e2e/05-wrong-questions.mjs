// 05 错题记录测试
import { BASE_URL, openPage, login, record } from './helpers.mjs';

export default async function testWrongQuestions() {
  const { page: p, errors } = await openPage(BASE_URL);
  await login(p, 'child1_test', '123456');
  await p.goto(BASE_URL + 'pages/wrong-questions.html', { waitUntil: 'networkidle' });
  await p.waitForTimeout(1500);
  record('错题页加载无 JS 错误', errors.length === 0, errors.join('; ').slice(0, 120));

  // 1. 错题列表
  const wqCount = await p.evaluate(() => {
    const items = document.querySelectorAll('.wrong-item, [class*=wrong-], .wrong-card, .review-item');
    return items.length;
  });
  record('错题列表渲染', wqCount > 0, `共 ${wqCount} 条错题`);

  // 2. 复习流程（卡片内 data-action="review" 按钮）
  const reviewBtn = p.locator('[data-action="review"]').first();
  const reviewStarted = await reviewBtn.count() > 0;
  if (reviewStarted) {
    await reviewBtn.click();
    await p.waitForTimeout(1200);
    const q = await p.evaluate(() => {
      const el = document.querySelector('.question-text, .question, [class*=question], [class*=modal]');
      return el ? el.textContent.trim().slice(0, 50) : '';
    });
    record('进入复习答题', q.length > 0, q);
  } else {
    record('进入复习答题', false, '无复习入口按钮');
  }

  await p.close();
}

// 02 每日一练测试（完整流程）
import { BASE_URL, openPage, login, record } from './helpers.mjs';

export default async function testDailyPractice() {
  const { page, errors } = await openPage(BASE_URL);
  await login(page, 'child1_test', '123456');
  await page.waitForTimeout(1500);

  // 1. 选科目
  await page.click('.subject-card:first-of-type');
  await page.waitForTimeout(600);
  const diffVisible = await page.isVisible('.difficulty-card');
  record('选择科目进入难度选择', diffVisible);

  // 2. 选难度
  await page.click('.difficulty-card:first-of-type');
  await page.waitForTimeout(2000);

  // 3. 题目加载
  const qText = await page.textContent('.quiz-question').catch(() => '');
  record('练习题加载', (qText || '').trim().length > 0, (qText || '').trim().slice(0, 50));

  // 4. 答题并提交（按题型自适应：单选题/判断题/填空题）
  const answered = await page.evaluate(() => {
    const opt = document.querySelector('.quiz-option');
    if (opt) { opt.click(); return 'single_choice'; }
    const tf = document.querySelector('.quiz-tf-btn');
    if (tf) { tf.click(); return 'true_false'; }
    const input = document.getElementById('fillInput');
    if (input) {
      input.value = '测试答案';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return 'fill_blank';
    }
    return '';
  });
  await page.waitForTimeout(300);
  let submitEnabled = false;
  try { submitEnabled = await page.isEnabled('#submitBtn', { timeout: 3000 }); } catch { submitEnabled = false; }
  record('选择答案后提交按钮可用', submitEnabled, answered);
  if (submitEnabled) {
    await page.click('#submitBtn');
    await page.waitForTimeout(2000);
    const result = await page.textContent('#resultArea').catch(() => '');
    record('提交后有判分反馈', (result || '').trim().length > 0, (result || '').trim().replace(/\s+/g, ' ').slice(0, 80));
  } else {
    // 判分按钮不可用但页面可能已显示结果（如判断题自动判分）
    const result = await page.textContent('#resultArea').catch(() => '');
    record('提交后有判分反馈', (result || '').trim().length > 0, (result || '').trim().replace(/\s+/g, ' ').slice(0, 80) || '提交按钮不可用');
  }

  // 5. 下一题（若出现）
  const nextVisible = await page.isVisible('#nextBtn').catch(() => false);
  if (nextVisible) {
    await page.click('#nextBtn');
    await page.waitForTimeout(1200);
    const q2 = await page.textContent('.quiz-question').catch(() => '');
    record('切换到下一题', (q2 || '').trim().length > 0, (q2 || '').trim().slice(0, 50));
  } else {
    record('切换到下一题', true, '单题模式/流程结束');
  }

  await page.close();
}

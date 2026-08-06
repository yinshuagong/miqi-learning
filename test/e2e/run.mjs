// 端到端测试主入口 run.mjs
// 用法: node test/e2e/run.mjs
import { startBrowser, stopBrowser, printReport } from './helpers.mjs';
import testAuth from './01-auth.mjs';
import testDailyPractice from './02-daily-practice.mjs';
import testTasks from './03-tasks.mjs';
import testHabits from './04-habits.mjs';
import testWrongQuestions from './05-wrong-questions.mjs';
import testPet from './06-pet.mjs';
import testParentDashboard from './07-parent.mjs';

console.log('🧪 米奇学习大闯关 - 端到端测试开始\n');

let ok = true;
try {
  await startBrowser();

  console.log('【模块 1/7】认证（登录/注册）');
  await testAuth();
  console.log('');

  console.log('【模块 2/7】每日一练');
  await testDailyPractice();
  console.log('');

  console.log('【模块 3/7】任务清单');
  await testTasks();
  console.log('');

  console.log('【模块 4/7】习惯养成');
  await testHabits();
  console.log('');

  console.log('【模块 5/7】错题记录');
  await testWrongQuestions();
  console.log('');

  console.log('【模块 6/7】九尾狐宠物');
  await testPet();
  console.log('');

  console.log('【模块 7/7】家长总览');
  await testParentDashboard();
} catch (err) {
  console.error('测试运行异常:', err.message);
  ok = false;
} finally {
  ok = printReport() && ok;
  await stopBrowser();
}

process.exit(ok ? 0 : 1);

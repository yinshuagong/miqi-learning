import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { BASE_URL } from './helpers.mjs';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const FRONTEND_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'frontend');
const FRONTEND_CSS = join(FRONTEND_ROOT, 'css');
const FRONTEND_PAGES = join(FRONTEND_ROOT, 'pages');

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const base = BASE_URL.replace(/\/$/, '');
const checks = [];

async function createPage(role, width = 390, apiOverride) {
  const page = await browser.newPage({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript((userRole) => {
    localStorage.setItem('miqi_token', 'local-ui-test-placeholder');
    localStorage.setItem('miqi_user', JSON.stringify({ id: 1, username: 'ui-test', nickname: '测试用户', role: userRole, points: 20 }));
  }, role);
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    let data = {};
    if (path.endsWith('/auth/me')) data = { user: { id: 1, username: 'ui-test', nickname: '测试用户', role, points: 20 } };
    else if (path.endsWith('/auth/children')) data = { children: [{ id: 1, name: '米奇', grade: 1, username: 'ui-test', bind_code: 'TEST' }] };
    else if (path.endsWith('/audit-logs')) data = { logs: [] };
    else if (path.includes('/reports/daily')) data = { report: { study_time: 20, question_count: 10, correct_rate: 90, points: 8, total_points: 30 } };
    else if (path.includes('/reports/weekly')) data = { report: { points_summary: { total: 8, by_source: {} }, daily_stats: [] } };
    else if (path.endsWith('/questions/topics')) data = { topics: [] };
    else if (path.endsWith('/questions')) data = { questions: [], total: 0 };
    else if (path.endsWith('/points/deduct-records')) data = { records: [] };
    else if (path.endsWith('/notifications/unread-count')) data = { count: 0 };
    else if (path.endsWith('/notifications')) data = { notifications: [] };
    const override = apiOverride?.(path, route.request());
    if (override !== undefined) {
      const status = override.status ?? 200;
      await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(override.data ?? override) });
    } else {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
    }
  });
  return { page, errors };
}

function pass(name, detail = '') {
  checks.push({ name, passed: true, detail });
  console.log(`PASS ${name}${detail ? ` — ${detail}` : ''}`);
}

async function listOrder(page, selector, attribute) {
  return page.locator(selector).evaluateAll((elements, attr) => elements.map((element) => Number(element.dataset[attr])), attribute);
}

async function assertSameLine(page, firstSelector, secondSelector, label) {
  const first = await page.locator(firstSelector).boundingBox();
  const second = await page.locator(secondSelector).boundingBox();
  assert.ok(first && second, `${label}必须可见`);
  const firstCenter = first.y + first.height / 2;
  const secondCenter = second.y + second.height / 2;
  assert.ok(Math.abs(firstCenter - secondCenter) <= 2, `${label}应在同一行`);
  assert.ok(second.x >= first.x + first.width - 1, `${label}应紧随前一元素`);
}

async function dragHandle(page, itemSelector, idAttribute, fromId, toId) {
  const handle = page.locator(`${itemSelector}[data-${idAttribute}="${fromId}"] .sort-handle`);
  const target = page.locator(`${itemSelector}[data-${idAttribute}="${toId}"]`);
  const handleBox = await handle.boundingBox();
  const targetBox = await target.boundingBox();
  assert.ok(handleBox && targetBox, '拖动元素必须可见');
  const x = handleBox.x + handleBox.width / 2;
  const y = handleBox.y + handleBox.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(240);
  await page.mouse.move(x, targetBox.y + targetBox.height - 4, { steps: 12 });
  await page.mouse.up();
}

try {
  for (const role of ['child', 'parent']) {
    for (const width of [360, 390, 430]) {
      const { page, errors } = await createPage(role, width);
      const target = role === 'child' ? '/pages/daily-practice.html' : '/pages/parent-dashboard.html';
      await page.goto(base + target, { waitUntil: 'networkidle' });
      const metrics = await page.evaluate(() => {
        const items = [...document.querySelectorAll('.navbar-nav .nav-item')].map((element) => {
          const rect = element.getBoundingClientRect();
          return { left: rect.left, right: rect.right, width: rect.width, height: rect.height };
        });
        return { viewport: innerWidth, documentWidth: document.documentElement.scrollWidth, items };
      });
      assert.equal(metrics.items.length, 6);
      assert.equal(metrics.documentWidth, metrics.viewport);
      assert.ok(metrics.items.every((item) => item.left >= 0 && item.right <= metrics.viewport && item.width >= 44 && item.height >= 44));
      assert.deepEqual(errors, []);
      pass(`${role} ${width}px 导航与溢出`, `6 个入口，最小宽度 ${Math.min(...metrics.items.map((item) => item.width)).toFixed(1)}px`);
      await page.close();
    }
  }

  for (const width of [360, 390, 430]) {
    for (const [role, path] of [
    ['child', '/pages/daily-practice.html'],
    ['child', '/pages/tasks.html'],
    ['child', '/pages/habits.html'],
    ['child', '/pages/wrong-questions.html'],
    ['child', '/pages/pet.html'],
    ['child', '/pages/points.html'],
    ['child', '/pages/points-deduct.html'],
    ['parent', '/pages/parent-dashboard.html'],
    ['parent', '/pages/review.html'],
    ['parent', '/pages/reminders.html'],
    ['parent', '/pages/question-manage.html'],
    ['parent', '/pages/pet.html'],
    ['parent', '/pages/points.html'],
    ['parent', '/pages/points-deduct.html'],
  ]) {
    const { page, errors } = await createPage(role, width);
    await page.goto(base + path, { waitUntil: 'networkidle' });
    assert.equal(await page.locator('.navbar-nav .nav-item').count(), 6);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    assert.deepEqual(errors, []);
    const smallTargets = await page.locator('button, input:not([type="checkbox"]):not([type="radio"]), select, textarea, .btn, [role="button"]').evaluateAll((elements) => elements.flatMap((element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      if (rect.width === 0 || rect.height === 0 || style.visibility === 'hidden') return [];
      return rect.width < 44 || rect.height < 44 ? [(() => {
        const hitSize = (pseudo) => {
          const style = getComputedStyle(element, pseudo);
          const inset = (value) => value.endsWith('px') ? -parseFloat(value) : 0;
          return style.content === 'none'
            ? { width: rect.width, height: rect.height }
            : { width: rect.width + inset(style.left) + inset(style.right), height: rect.height + inset(style.top) + inset(style.bottom) };
        };
        const before = hitSize('::before');
        const after = hitSize('::after');
        const hitWidth = Math.max(before.width, after.width);
        const hitHeight = Math.max(before.height, after.height);
        return hitWidth < 44 || hitHeight < 44 ? { tag: element.tagName, id: element.id, className: element.className, text: element.textContent.trim().slice(0, 24), width: rect.width, height: rect.height, hitWidth, hitHeight } : null;
      })()].filter(Boolean) : [];
    }));
    assert.deepEqual(smallTargets, [], `${role} ${path} 存在小于 44px 的控件`);
    pass(`${role} ${width}px ${path} 页面回归`);
    await page.close();
    }
  }

  {
    const { page, errors } = await createPage('parent');
    await page.goto(base + '/pages/parent-dashboard.html', { waitUntil: 'networkidle' });
    await page.locator('#navMore').click();
    assert.equal(await page.locator('#navMore').getAttribute('aria-expanded'), 'true');
    assert.equal(await page.locator('.nav-more-link:visible').count(), 3);
    await page.waitForFunction(() => document.activeElement.closest('#navMorePanel') !== null);
    assert.equal(await page.evaluate(() => document.activeElement.closest('#navMorePanel') !== null), true);
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#navMore').getAttribute('aria-expanded'), 'false');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'navMore');
    assert.deepEqual(errors, []);
    pass('更多导航键盘与焦点');
    await page.close();
  }

  {
    const calls = [];
    const reviews = [
      { id: 11, kind: 'task', name: '完成数学作业', child_name: '米奇', status: 'pending', points: 5, created_at: '2026-11-28T08:00:00Z' },
      { id: 12, kind: 'habit', name: '刷牙洗脸', child_name: '米奇', status: 'pending', points: 2, created_at: '2026-11-28T08:05:00Z' },
    ];
    const { page, errors } = await createPage('parent', 390, (path, request) => {
      if (path.endsWith('/reviews') && request.method() === 'GET') return { reviews, pending: 2 };
      if (path.startsWith('/api/reviews/') && request.method() === 'POST') {
        calls.push(path);
        return path.endsWith('/task/11/approve') ? {} : { status: 500, data: { message: '模拟审核失败' } };
      }
      return undefined;
    });
    await page.goto(base + '/pages/review.html', { waitUntil: 'networkidle' });
    await page.locator('#selectAllReviews').check();
    await page.locator('#batchApprove').click();
    await page.locator('#batchStatus').filter({ hasText: '成功 1 条，失败 1 条' }).waitFor();
    assert.equal(calls.length, 2);
    await page.locator('[data-act="reject"][data-id="11"]').click();
    assert.equal(await page.locator('[data-action="confirm"]').evaluate((button) => button.classList.contains('btn-danger')), true);
    await page.locator('[data-action="confirm"]').click();
    await page.waitForFunction(() => document.querySelectorAll('[data-act="reject"][data-id="11"]').length === 1 && !document.querySelector('[role="dialog"]'));
    assert.equal(calls.at(-1), '/api/reviews/task/11/reject');
    assert.deepEqual(errors, []);
    pass('审核批量操作与危险确认', '逐条调用、部分失败汇总、拒绝二次确认');
    await page.close();
  }

  {
    const tasks = [
      { id: 1, title: '未完成任务', category: 'study', points: 5, daily_limit: 3, repeat_type: 'daily', today_count: 0, pending_count: 0 },
      { id: 2, title: '部分完成任务', category: 'study', points: 5, daily_limit: 3, repeat_type: 'daily', today_count: 1, pending_count: 0 },
      { id: 3, title: '待审核可继续任务', category: 'study', points: 5, daily_limit: 3, repeat_type: 'daily', today_count: 1, pending_count: 1 },
      { id: 4, title: '待审核满额任务', category: 'study', points: 5, daily_limit: 3, repeat_type: 'daily', today_count: 0, pending_count: 3 },
      { id: 5, title: '已完成任务', category: 'study', points: 5, daily_limit: 3, repeat_type: 'daily', today_count: 3, pending_count: 0 },
    ];
    const completeCalls = [];
    const { page, errors } = await createPage('child', 390, (path, request) => {
      if (path.endsWith('/tasks') && request.method() === 'GET') return { tasks };
      if (path.endsWith('/tasks/3/complete') && request.method() === 'POST') {
        completeCalls.push(3);
        return { record_id: 301 };
      }
      return undefined;
    });
    await page.goto(base + '/pages/tasks.html', { waitUntil: 'networkidle' });
    const card = (id) => page.locator(`.task-card[data-task-id="${id}"]`);
    const button = (id) => card(id).locator('.task-complete-btn');
    const badge = (id) => card(id).locator('.task-status-badge');
    await button(1).waitFor();
    assert.equal(await page.locator('.task-card').count(), 5);
    assert.deepEqual(await Promise.all([1, 2, 3, 4, 5].map((id) => badge(id).innerText())), [
      '待完成 0/3',
      '1/3',
      '2/3 · 待审核1次',
      '3/3 · 待审核3次',
      '已完成 3/3',
    ]);
    assert.equal(await badge(2).getAttribute('aria-label'), '进行中 1/3');
    assert.deepEqual(await Promise.all([1, 2, 3, 4, 5].map((id) => button(id).locator('.task-check-mark').innerText())), ['+', '+', '+', '⏳', '✓']);
    assert.deepEqual(await Promise.all([1, 2, 3, 4, 5].map((id) => button(id).locator('.task-complete-label').innerText())), [
      '完成任务',
      '再完成一次',
      '再完成一次',
      '待审核 3次',
      '已完成 3/3',
    ]);
    assert.deepEqual(await Promise.all([1, 2, 3, 4, 5].map((id) => button(id).isDisabled())), [false, false, false, true, true]);
    assert.equal(await button(5).evaluate((element) => element.classList.contains('checked')), true);
    const requestPromise = page.waitForRequest((request) => request.url().endsWith('/api/tasks/3/complete') && request.method() === 'POST');
    await button(3).click();
    await requestPromise;
    await badge(3).filter({ hasText: '3/3 · 待审核2次' }).waitFor();
    assert.deepEqual(completeCalls, [3]);
    assert.equal(await button(3).isDisabled(), true);
    assert.deepEqual(errors, []);
    pass('任务多次完成状态与操作', '进度、待审核与可执行操作分离，满额后禁用');
    await page.close();
  }

  {
    const { page, errors } = await createPage('parent', 390, (path, request) => {
      if (path.endsWith('/reports/settings') && request.method() === 'PUT') return { status: 500, data: { message: '模拟保存失败' } };
      return undefined;
    });
    await page.goto(base + '/pages/parent-dashboard.html', { waitUntil: 'networkidle' });
    await page.locator('#setStudyLimit').fill('30');
    await page.locator('#btnSaveSettings').click();
    await page.locator('#settingsStatus').filter({ hasText: '保存失败' }).waitFor();
    assert.equal(await page.locator('.toast').filter({ hasText: '设置已保存' }).count(), 0);
    assert.deepEqual(errors, []);
    pass('家长设置失败提示', '失败状态可见且不误报成功');
    await page.close();
  }

  {
    const deducted = [];
    const { page, errors } = await createPage('parent', 390, (path, request) => {
      if (path.endsWith('/auth/children')) return { children: [{ id: 1, nickname: '米奇', points: 20, grade: 1, username: 'ui-test' }] };
      if (path.endsWith('/points/deduct') && request.method() === 'POST') {
        deducted.push(request.postDataJSON());
        return { points: 5, current: 15 };
      }
      return undefined;
    });
    await page.goto(base + '/pages/points-deduct.html', { waitUntil: 'networkidle' });
    await page.locator('#ddPoints').fill('5');
    await page.locator('#ddReason').fill('测试扣除');
    await page.locator('#ddBtn').click();
    const dialogText = await page.locator('[role="dialog"]').innerText();
    assert.match(dialogText, /米奇/);
    assert.match(dialogText, /当前余额：20 分/);
    assert.match(dialogText, /扣后余额：15 分/);
    await page.locator('[data-action="confirm"]').click();
    await page.waitForFunction(() => document.querySelector('#ddPoints').value === '');
    assert.deepEqual(deducted, [{ child_id: 1, points: 5, reason: '测试扣除' }]);
    await page.locator('#ddPoints').fill('21');
    await page.locator('#ddBtn').click();
    assert.equal(await page.locator('[role="dialog"]').count(), 0);
    assert.equal(await page.locator('.toast').filter({ hasText: '余额不足' }).count(), 1);
    assert.equal(deducted.length, 1);
    assert.deepEqual(errors, []);
    pass('积分扣除余额确认', '展示孩子与扣后余额，拒绝超额扣除');
    await page.close();
  }

  {
    const { page, errors } = await createPage('parent', 390, (path) => {
      if (path.endsWith('/reminders/status')) return { enabled: true, configured: true, interval_ms: 60000 };
      if (path.endsWith('/reminders/rules')) return { rules: [] };
      if (path.endsWith('/reminders/instances')) return { instances: [] };
      if (path.endsWith('/tasks')) return { tasks: [] };
      if (path.endsWith('/habits')) return { habits: [] };
      return undefined;
    });
    await page.goto(base + '/pages/reminders.html', { waitUntil: 'networkidle' });
    await page.locator('#btnNewRule').click();
    assert.equal(await page.locator('#ruleFormCard').isVisible(), true);
    assert.deepEqual(await page.locator('#ruleForm > fieldset > legend').allTextContents(), ['规则', '设备', '时间与重复', '静默与有效期']);
    assert.match(await page.locator('#ruleFormCard').innerText(), /不代表设备已接入或在线/);
    assert.deepEqual(errors, []);
    pass('提醒表单结构与设备说明', '规则→设备→时间→静默，明确接入状态');
    await page.close();
  }

  {
    const { page, errors } = await createPage('parent');
    await page.goto(base + '/pages/question-manage.html', { waitUntil: 'networkidle' });
    await page.locator('.ui-empty-action').filter({ hasText: '添加题目' }).click();
    await page.getByRole('dialog').waitFor();
    assert.match(await page.getByRole('dialog').innerText(), /添加题目/);
    assert.deepEqual(errors, []);
    pass('题库空状态下一步', '可直接从空状态打开添加题目');
    await page.close();
  }

  {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await page.goto(base + '/index.html', { waitUntil: 'networkidle' });
    await page.getByRole('button', { name: '注册', exact: true }).focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#tabRegister').getAttribute('aria-pressed'), 'true');
    await page.locator('#roleParent').click();
    assert.equal(await page.locator('#roleParent').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('#roleChild').getAttribute('aria-pressed'), 'false');
    assert.deepEqual(await page.locator('label[for]').evaluateAll((labels) => labels.map((label) => label.htmlFor)), ['loginUsername', 'loginPassword', 'regUsername', 'regNickname', 'regPassword']);
    pass('登录注册语义与键盘');

    await page.evaluate(() => {
      const trigger = document.createElement('button');
      trigger.id = 'modalTrigger';
      trigger.textContent = '打开弹窗';
      document.body.appendChild(trigger);
      trigger.addEventListener('click', () => showModal({ title: '测试弹窗', content: '<input aria-label="弹窗输入框">' }));
      trigger.focus();
      trigger.click();
    });
    await page.locator('[role="dialog"]').waitFor();
    assert.equal(await page.locator('[data-action="confirm"]').evaluate((button) => button.classList.contains('btn-danger')), false);
    await page.evaluate(() => new Promise(requestAnimationFrame));
    await page.keyboard.press('Shift+Tab');
    assert.equal(await page.evaluate(() => document.activeElement.closest('[role="dialog"]') !== null), true);
    await page.keyboard.press('Escape');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'modalTrigger');
    pass('弹窗焦点循环与恢复');

    await page.evaluate(() => {
      document.getElementById('modalTrigger').click();
      ui.closeModal();
      showModal({ title: '危险操作', content: '<p>确认继续</p>', danger: true, showCancel: false });
    });
    assert.equal(await page.locator('[data-action="confirm"]').evaluate((button) => button.classList.contains('btn-danger')), true);
    await page.keyboard.press('Escape');
    pass('危险操作弹窗样式');

    await page.evaluate(() => {
      showToast('测试消息', 'info', 50);
      showLoading('测试加载');
    });
    assert.deepEqual(await page.evaluate(() => ({
      toastRole: document.querySelector('.toast-container').getAttribute('role'),
      toastLive: document.querySelector('.toast-container').getAttribute('aria-live'),
      loadingRole: document.querySelector('.loading-overlay').getAttribute('role'),
      spinnerHidden: document.querySelector('.loading-spinner').getAttribute('aria-hidden'),
    })), { toastRole: 'status', toastLive: 'polite', loadingRole: 'status', spinnerHidden: 'true' });
    pass('Toast 与 Loading 状态播报');
    await page.close();
  }

  {
    const tasksById = new Map([
      [5, { id: 5, title: '已完成任务', category: 'study', points: 5, daily_limit: 3, repeat_type: 'daily', today_count: 3, pending_count: 0 }],
      [2, { id: 2, title: '部分完成任务', category: 'study', points: 5, daily_limit: 3, repeat_type: 'daily', today_count: 1, pending_count: 0 }],
      [4, { id: 4, title: '待审核满额任务', category: 'study', points: 5, daily_limit: 3, repeat_type: 'daily', today_count: 0, pending_count: 3 }],
      [1, { id: 1, title: '未完成任务', category: 'study', points: 5, daily_limit: 3, repeat_type: 'daily', today_count: 0, pending_count: 0 }],
      [3, { id: 3, title: '待审核可继续任务', category: 'study', points: 5, daily_limit: 3, repeat_type: 'daily', today_count: 1, pending_count: 1 }],
    ]);
    let order = [5, 2, 4, 1, 3];
    const reorderCalls = [];
    const { page, errors } = await createPage('child', 390, (path, request) => {
      if (path.endsWith('/tasks') && request.method() === 'GET') return { tasks: order.map((id) => tasksById.get(id)) };
      if (path.endsWith('/tasks/1/complete') && request.method() === 'POST') return { record_id: 901 };
      if (path.endsWith('/tasks/reorder') && request.method() === 'PUT') {
        const ids = request.postDataJSON().ids;
        reorderCalls.push(ids);
        order = ids;
        return { success: true, data: { updated: ids.length } };
      }
      return undefined;
    });
    await page.goto(base + '/pages/tasks.html', { waitUntil: 'networkidle' });
    const taskSelector = '#tasksList .task-card';
    assert.deepEqual(await listOrder(page, taskSelector, 'taskId'), [5, 2, 4, 1, 3]);
    await assertSameLine(page, '.task-card[data-task-id="2"] .task-title', '.task-card[data-task-id="2"] .task-status-badge', '任务进行中进度');
    await assertSameLine(page, '.task-card[data-task-id="2"] .task-points-info', '.task-card[data-task-id="2"] .task-schedule-badge', '任务每日标签');
    await page.locator('.task-card[data-task-id="1"] .task-complete-btn').click();
    await page.locator('.task-card[data-task-id="1"] .task-status-badge').filter({ hasText: '待审核1次' }).waitFor();
    assert.deepEqual(await listOrder(page, taskSelector, 'taskId'), [5, 2, 4, 1, 3]);

    await dragHandle(page, taskSelector, 'task-id', 5, 3);
    await page.waitForFunction(() => !document.querySelector('#tasksList.is-saving'));
    assert.deepEqual(await listOrder(page, taskSelector, 'taskId'), [2, 4, 1, 3, 5]);
    assert.deepEqual(reorderCalls, [[2, 4, 1, 3, 5]]);

    await page.reload({ waitUntil: 'networkidle' });
    assert.deepEqual(await listOrder(page, taskSelector, 'taskId'), [2, 4, 1, 3, 5]);
    await page.locator('.task-card[data-task-id="2"] .sort-handle').focus();
    await page.keyboard.press('ArrowDown');
    await page.waitForFunction(() => !document.querySelector('#tasksList.is-saving'));
    assert.deepEqual(await listOrder(page, taskSelector, 'taskId'), [4, 2, 1, 3, 5]);
    assert.deepEqual(reorderCalls.at(-1), [4, 2, 1, 3, 5]);
    assert.deepEqual(errors, []);
    pass('任务固定顺序与拖动持久化', '打卡不重排，长按拖动、刷新保持、键盘可调');
    await page.close();
  }

  {
    const habitsById = new Map([
      [3, { id: 3, name: '已完成习惯', category: 'study', points: 5, daily_limit: 3, today_count: 3, pending_count: 0 }],
      [1, { id: 1, name: '未打卡习惯', category: 'study', points: 5, daily_limit: 3, today_count: 0, pending_count: 0 }],
      [2, { id: 2, name: '进行中习惯', category: 'study', points: 5, daily_limit: 3, today_count: 1, pending_count: 0 }],
    ]);
    let order = [3, 1, 2];
    const reorderCalls = [];
    const { page, errors } = await createPage('child', 390, (path, request) => {
      if (path.endsWith('/habits') && request.method() === 'GET') return { habits: order.map((id) => habitsById.get(id)) };
      if (path.endsWith('/habits/1/checkin') && request.method() === 'POST') return { record_id: 902 };
      if (path.endsWith('/habits/reorder') && request.method() === 'PUT') {
        const ids = request.postDataJSON().ids;
        reorderCalls.push(ids);
        order = ids;
        return { success: true, data: { updated: ids.length } };
      }
      return undefined;
    });
    await page.goto(base + '/pages/habits.html', { waitUntil: 'networkidle' });
    const habitSelector = '#habitsList .habit-card';
    assert.deepEqual(await listOrder(page, habitSelector, 'habitId'), [3, 1, 2]);
    await assertSameLine(page, '.habit-card[data-habit-id="3"] .habit-name', '.habit-card[data-habit-id="3"] .habit-status', '习惯已完成状态');
    await page.locator('.habit-card[data-habit-id="1"] .habit-checkin-btn').click();
    await page.locator('.habit-card[data-habit-id="1"] .habit-status.pending').waitFor();
    assert.deepEqual(await listOrder(page, habitSelector, 'habitId'), [3, 1, 2]);

    await dragHandle(page, habitSelector, 'habit-id', 3, 2);
    await page.waitForFunction(() => !document.querySelector('#habitsList.is-saving'));
    assert.deepEqual(await listOrder(page, habitSelector, 'habitId'), [1, 2, 3]);
    assert.deepEqual(reorderCalls, [[1, 2, 3]]);
    await page.reload({ waitUntil: 'networkidle' });
    assert.deepEqual(await listOrder(page, habitSelector, 'habitId'), [1, 2, 3]);
    assert.deepEqual(errors, []);
    pass('习惯固定顺序与拖动持久化', '打卡不重排，长按拖动后刷新保持');
    await page.close();
  }

  {
    const tasks = [1, 2, 3].map((id) => ({ id, title: `任务${id}`, category: 'study', points: 5, daily_limit: 3, repeat_type: 'daily', today_count: 0, pending_count: 0 }));
    const { page, errors } = await createPage('child', 390, (path, request) => {
      if (path.endsWith('/tasks') && request.method() === 'GET') return { tasks };
      if (path.endsWith('/tasks/reorder') && request.method() === 'PUT') return { status: 500, data: { message: '模拟保存失败' } };
      return undefined;
    });
    await page.goto(base + '/pages/tasks.html', { waitUntil: 'networkidle' });
    await dragHandle(page, '#tasksList .task-card', 'task-id', 1, 3);
    await page.locator('.toast').filter({ hasText: '模拟保存失败' }).waitFor();
    await page.waitForFunction(() => !document.querySelector('#tasksList.is-saving'));
    assert.deepEqual(await listOrder(page, '#tasksList .task-card', 'taskId'), [1, 2, 3]);
    assert.deepEqual(errors, []);
    pass('排序失败自动回滚', '接口失败时恢复原顺序并提示');
    await page.close();
  }

  // 角色文案层：同一 URL 下家长与孩子必须看到不同的标题，
  // 否则会出现「家长打开任务页读到『等待家长审核』」这种角色错位
  {
    const pairs = [
      ['/pages/tasks.html', '任务清单', '任务管理'],
      ['/pages/habits.html', '好习惯养成', '习惯管理'],
      ['/pages/pet.html', '我的宠物', '积分兑换'],
      ['/pages/wrong-questions.html', '错题记录', '错题统计'],
      ['/pages/points.html', '积分明细', '孩子的积分明细'],
    ];
    for (const [path, childH1, parentH1] of pairs) {
      for (const [role, expected] of [['child', childH1], ['parent', parentH1]]) {
        const { page, errors } = await createPage(role, 390);
        await page.goto(base + path, { waitUntil: 'networkidle' });
        assert.equal((await page.locator('.ui-page-title').textContent()).trim(), expected, `${path} 在 ${role} 下的标题不正确`);
        assert.ok((await page.title()).startsWith(expected), `${path} 在 ${role} 下的 document.title 未跟随角色`);
        assert.deepEqual(errors, []);
        await page.close();
      }
    }
    pass('角色文案层', '同一 URL 家长/孩子标题与页面名不同');
  }

  // 家长总览「待审核」区块：不能只有一个跳转按钮，
  // 家长应当一眼看到有几条在等、分别是谁的什么
  {
    const { page, errors } = await createPage('parent', 390, (path) => {
      if (path.endsWith('/reviews')) {
        return {
          reviews: [
            { id: 1, kind: 'task', name: '整理书包', child_name: '米奇', points: 10, status: 'pending', created_at: '2026-12-08T20:00:00Z' },
            { id: 2, kind: 'habit', name: '练琴', child_name: '米奇', points: 5, status: 'pending', created_at: '2026-12-08T19:00:00Z' },
            { id: 3, kind: 'task', name: '读绘本', child_name: '米妮', points: 8, status: 'pending', created_at: '2026-12-08T18:00:00Z' },
            { id: 4, kind: 'task', name: '口算', child_name: '米妮', points: 6, status: 'pending', created_at: '2026-12-08T17:00:00Z' },
          ],
          total: 4,
          pending: 4,
        };
      }
      return undefined;
    });
    await page.goto(base + '/pages/parent-dashboard.html', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.querySelector('#pendingList')?.getAttribute('aria-busy') === 'false');
    assert.equal(await page.locator('#pendingList .pending-item').count(), 3, '只展示前 3 条');
    const text = await page.locator('#pendingList').textContent();
    assert.ok(text.includes('共') && text.includes('4'), '应显示待审核总数');
    assert.ok(text.includes('米奇') && text.includes('习惯打卡'), '条目应含孩子名与类型');
    assert.ok(text.includes('还有 1 条'), '超出部分应提示还有多少');
    assert.deepEqual(errors, []);
    await page.close();
  }
  {
    const { page } = await createPage('parent', 390, (path) => {
      if (path.endsWith('/reviews')) return { reviews: [], total: 0, pending: 0 };
      return undefined;
    });
    await page.goto(base + '/pages/parent-dashboard.html', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.querySelector('#pendingList')?.getAttribute('aria-busy') === 'false');
    assert.ok((await page.locator('#pendingList').textContent()).includes('没有待审核事项'), '无待审核时应给正向空状态');
    pass('家长总览待审核区块', '有数据展示前 3 条，无数据展示正向空状态');
    await page.close();
  }

  // 页面留白令牌：顶部必须避开顶部导航，底部必须避开移动端 Tab 栏。
  // 这两个值原先在 10 个文件里各写一份 calc(84px + safe-top)，而
  // .points-main / .deduct-main 不是 .page-main，一条兜底都没吃到，最后一条记录被 Tab 栏盖住。
  {
    const pages = [
      ['/pages/daily-practice.html', 'child'], ['/pages/tasks.html', 'child'],
      ['/pages/habits.html', 'child'], ['/pages/wrong-questions.html', 'child'],
      ['/pages/pet.html', 'child'], ['/pages/points.html', 'child'],
      ['/pages/review.html', 'parent'], ['/pages/parent-dashboard.html', 'parent'],
      ['/pages/reminders.html', 'parent'], ['/pages/question-manage.html', 'parent'],
      ['/pages/points-deduct.html', 'parent'],
    ];
    for (const [path, role] of pages) {
      const { page } = await createPage(role, 390);
      await page.goto(base + path, { waitUntil: 'networkidle' });
      const box = await page.evaluate(() => {
        const main = document.querySelector('main');
        const cs = getComputedStyle(main);
        const nav = document.querySelector('.navbar');
        const tab = document.querySelector('.navbar-nav');
        return {
          pt: parseFloat(cs.paddingTop),
          pb: parseFloat(cs.paddingBottom),
          navH: nav ? nav.getBoundingClientRect().height : 0,
          tabH: tab && getComputedStyle(tab).position === 'fixed' ? tab.getBoundingClientRect().height : 0,
        };
      });
      assert.ok(box.pt >= box.navH, `${path} 顶部留白 ${box.pt} 小于导航高度 ${box.navH}`);
      assert.ok(box.pb >= box.tabH, `${path} 底部留白 ${box.pb} 小于 Tab 栏高度 ${box.tabH}`);
      await page.close();
    }
    pass('页面留白令牌', '11 个页面顶部避开导航、底部避开 Tab 栏');
  }

  // 三态组件：加载态必须有自己的语义，不能借用空状态的皮
  {
    const { page, errors } = await createPage('parent', 390);
    await page.goto(base + '/pages/review.html', { waitUntil: 'networkidle' });
    const result = await page.evaluate(() => {
      const box = document.getElementById('reviewList');
      ui.showLoadingState(box, '正在加载');
      const loading = box.querySelector('.ui-state-loading');
      const busy = box.getAttribute('aria-busy');
      ui.showEmpty(box, '空');
      const emptyBusy = box.getAttribute('aria-busy');
      return { hasLoading: !!loading, hasRole: loading?.getAttribute('role'), busy, emptyBusy, text: box.textContent.trim() };
    });
    assert.equal(result.hasLoading, true, '加载态应有 .ui-state-loading');
    assert.equal(result.hasRole, 'status', '加载态应声明 role=status');
    assert.equal(result.busy, 'true', '加载中 aria-busy 应为 true');
    assert.equal(result.emptyBusy, 'false', '加载结束应复位 aria-busy');
    assert.deepEqual(errors, []);
    pass('三态加载/空状态语义', '加载态独立语义，aria-busy 正确切换');
    await page.close();
  }

  // 每日学习时长上限：家长设置后孩子端 hero 要显示「已学/上限」，超限时提示；
  // 家长总览统计卡与周趋势图要能看到上限（之前只存不用）
  {
    const { page, errors } = await createPage('child', 390, (path) => {
      if (path.endsWith('/reports/settings')) return { settings: { study_time_limit: 15, daily_goal: 10 } };
      return undefined;
    });
    await page.goto(base + '/pages/daily-practice.html', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => {
      const hero = document.getElementById('dpHero');
      return hero && !hero.hidden && document.getElementById('dpHeroStreak')?.textContent.includes('/');
    });
    const streak = page.locator('#dpHeroStreak');
    assert.equal((await streak.textContent()).trim(), '学习 20/15 分钟');
    assert.ok((await streak.getAttribute('class')).includes('is-over'), '超限时徽章应加 is-over');
    assert.ok((await page.locator('#dpHeroRemain').textContent()).includes('已超过学习时长上限 15 分钟'));
    assert.deepEqual(errors, []);
    pass('每日一练学习时长上限', '超限显示「学习 20/15 分钟」并提示休息');
    await page.close();
  }
  {
    const { page, errors } = await createPage('child', 390, (path) => {
      if (path.endsWith('/reports/settings')) return { settings: { study_time_limit: 30 } };
      return undefined;
    });
    await page.goto(base + '/pages/daily-practice.html', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.getElementById('dpHeroStreak')?.textContent.includes('/'));
    const streak = page.locator('#dpHeroStreak');
    assert.equal((await streak.textContent()).trim(), '学习 20/30 分钟');
    assert.ok(!(await streak.getAttribute('class')).includes('is-over'), '未超限不应标红');
    assert.ok(!(await page.locator('#dpHeroRemain').textContent()).includes('已超过'), '未超限不应提示超限');
    assert.deepEqual(errors, []);
    pass('每日一练未超上限', '只显示进度，不出现超限提示');
    await page.close();
  }
  {
    const { page, errors } = await createPage('parent', 390, (path) => {
      if (path.endsWith('/reports/settings')) return { settings: { study_time_limit: 15 } };
      if (path.includes('/reports/weekly')) {
        return {
          report: {
            points_summary: { total: 8, by_source: {} },
            daily: [
              { date: '2026-12-14', study_time: 30 },
              { date: '2026-12-15', study_time: 12 },
            ],
          },
        };
      }
      return undefined;
    });
    await page.goto(base + '/pages/parent-dashboard.html', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => document.querySelector('#weeklyChart .trend-limit'));
    const statText = await page.locator('#statsGrid').textContent();
    assert.ok(statText.includes('每日上限 15 分钟'), '统计卡应展示每日上限');
    assert.ok(statText.includes('已超上限'), '今日时长 20 > 15 应标已超上限');
    assert.equal((await page.locator('#weeklyChart .trend-limit').count()), 1, '趋势图应有上限参考线');
    assert.equal((await page.locator('#weeklyChart .trend-limit-label').textContent()).trim(), '上限 15');
    assert.ok((await page.locator('#weeklyChart .trend-legend').textContent()).includes('上限 15 分钟'));
    assert.equal((await page.locator('#setStudyLimit').inputValue()), '15', '设置表单应回填上限');
    assert.deepEqual(errors, []);
    pass('家长总览学习时长上限', '统计卡明细 + 周趋势上限线与图例');
    await page.close();
  }

  // 断点收敛：全项目只允许 360 / 768 / 1024 三档。
  // 改造前有 340/400/480/600/640/900/769 九种混用，同一台 620px 设备上
  // 导航已经切成底部 Tab 栏，pet 页却还是桌面双栏。
  {
    const ALLOWED = new Set(['360', '768', '1024']);
    const files = readdirSync(FRONTEND_CSS).filter((f) => f.endsWith('.css')).map((f) => join(FRONTEND_CSS, f));
    const htmlFiles = readdirSync(FRONTEND_PAGES).filter((f) => f.endsWith('.html')).map((f) => join(FRONTEND_PAGES, f));
    const offenders = [];
    for (const file of [...files, ...htmlFiles, join(FRONTEND_ROOT, 'index.html')]) {
      const src = readFileSync(file, 'utf8');
      for (const match of src.matchAll(/@media\s*\(max-width:\s*(\d+)px/g)) {
        if (!ALLOWED.has(match[1])) offenders.push(`${file.split(/[\\/]/).slice(-2).join('/')}: ${match[1]}px`);
      }
    }
    assert.deepEqual(offenders, [], `出现了非标准断点：${offenders.join(', ')}`);
    pass('断点收敛为三档', '360 / 768 / 1024，无 340/400/480/600/640/900 残留');
  }

  console.log(`\nUI regression: ${checks.length}/${checks.length} passed`);
} finally {
  await browser.close();
}

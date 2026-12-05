import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { chromium } from 'playwright-core';

const frontendRoot = resolve('frontend');
const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

const server = createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const filePath = resolve(frontendRoot, `.${pathname === '/' ? '/index.html' : pathname}`);
    if (filePath !== frontendRoot && !filePath.startsWith(`${frontendRoot}${sep}`)) {
      res.writeHead(403).end();
      return;
    }
    const content = await readFile(filePath);
    res.writeHead(200, { 'Content-Type': mimeTypes[extname(filePath)] || 'application/octet-stream' });
    res.end(content);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
const base = `http://127.0.0.1:${server.address().port}`;

const state = {
  role: 'child',
  user: { id: 9001, username: 'ui_cancel_child', nickname: '撤销测试孩子', role: 'child', points: 0 },
  task: {
    id: 1,
    title: '每日阅读',
    description: '阅读 20 分钟',
    points: 10,
    category: 'study',
    repeat_type: 'daily',
    daily_limit: 2,
    today_count: 0,
    pending_count: 0,
    pending_records: [],
  },
  approvedTask: {
    id: 2,
    title: '已通过任务',
    points: 10,
    category: 'study',
    repeat_type: 'daily',
    daily_limit: 1,
    today_count: 1,
    pending_count: 0,
    pending_records: [],
  },
  rejectedTask: {
    id: 3,
    title: '已拒绝任务',
    points: 10,
    category: 'study',
    repeat_type: 'daily',
    daily_limit: 2,
    today_count: 0,
    pending_count: 0,
    pending_records: [],
  },
  habit: {
    id: 1,
    name: '早睡早起',
    description: '21 点前睡觉',
    category: 'study',
    points: 5,
    daily_limit: 2,
    today_count: 0,
    pending_count: 0,
    pending_records: [],
    streak: 5,
  },
  taskRecordId: 101,
  habitRecordId: 201,
  cancelCalls: [],
  conflictNextCancel: false,
};

const payload = (data, status = 200) => ({
  status,
  contentType: 'application/json',
  body: JSON.stringify(status < 400 ? { success: true, data } : {
    success: false,
    error: { code: 'SUBMISSION_ALREADY_PROCESSED', message: '该记录已处理，请刷新后查看' },
  }),
});

const installApiMock = async (page) => {
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api/, '');
    const method = request.method();

    if (path === '/auth/me' && method === 'GET') {
      return route.fulfill(payload({ user: state.user }));
    }
    if (path === '/notifications/unread-count' && method === 'GET') {
      return route.fulfill(payload({ count: 0 }));
    }
    if (path === '/notifications' && method === 'GET') {
      return route.fulfill(payload({ notifications: [] }));
    }
    if (path === '/tasks' && method === 'GET') {
      return route.fulfill(payload({ tasks: [state.task, state.approvedTask, state.rejectedTask] }));
    }
    if (/^\/tasks\/\d+\/complete$/.test(path) && method === 'POST') {
      state.task.today_count = 0;
      state.task.pending_count = 1;
      state.task.pending_records = [{ id: state.taskRecordId, created_at: new Date().toISOString() }];
      return route.fulfill(payload({ status: 'pending', record_id: state.taskRecordId, message: '已完成，等待家长审核' }));
    }
    if (/^\/habits$/.test(path) && method === 'GET') {
      return route.fulfill(payload({ habits: [state.habit] }));
    }
    if (/^\/habits\/\d+\/checkin$/.test(path) && method === 'POST') {
      state.habit.today_count = 0;
      state.habit.pending_count = 1;
      state.habit.pending_records = [{ id: state.habitRecordId, created_at: new Date().toISOString() }];
      return route.fulfill(payload({
        status: 'pending',
        record_id: state.habitRecordId,
        message: '打卡成功，等待家长审核',
        habit_points: state.habit.points,
        new_badges: [],
        points_earned: 0,
      }));
    }
    if (path === '/habits/statistics' && method === 'GET') {
      return route.fulfill(payload({ statistics: { daily: [] } }));
    }
    if (path === '/badges' && method === 'GET') {
      return route.fulfill(payload({
        badges: [{
          id: 1,
          name: '连续五天',
          description: '连续打卡 5 天',
          icon: '🏅',
          requirement_type: 'habit_streak',
          requirement_value: 5,
          points_reward: 20,
          custom: false,
          unlocked: false,
        }],
        total: 1,
        unlocked: 0,
      }));
    }
    if (/^\/reviews\/(task|habit)\/\d+\/cancel$/.test(path) && method === 'POST') {
      const [, , kind, id] = path.split('/');
      state.cancelCalls.push({ kind, id: Number(id) });
      if (state.conflictNextCancel) {
        state.conflictNextCancel = false;
        return route.fulfill(payload(null, 409));
      }
      if (kind === 'task') {
        state.task.today_count = 0;
        state.task.pending_count = 0;
        state.task.pending_records = [];
        state.taskRecordId += 1;
      } else {
        state.habit.today_count = 0;
        state.habit.pending_count = 0;
        state.habit.pending_records = [];
        state.habitRecordId += 1;
      }
      return route.fulfill(payload({ status: 'cancelled', already_cancelled: false }));
    }
    if (path === '/reviews' && method === 'GET') {
      const status = url.searchParams.get('status');
      const record = {
        kind: 'task',
        id: 101,
        name: '每日阅读',
        child_name: '撤销测试孩子',
        status,
        points: 10,
        created_at: new Date().toISOString(),
      };
      return route.fulfill(payload({ reviews: [record], pending: status === 'pending' ? 1 : 0 }));
    }
    return route.fulfill(payload({}));
  });
};

const newPage = async (browser, user) => {
  state.role = user.role;
  state.user = user;
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript((loginUser) => {
    localStorage.setItem('miqi_token', 'ui-test-token');
    localStorage.setItem('miqi_user', JSON.stringify(loginUser));
  }, user);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error'
      && !message.text().includes('favicon')
      && !message.text().includes('409 (Conflict)')) errors.push(message.text());
  });
  await installApiMock(page);
  return { context, page, errors };
};

let browser;
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true });

  {
    const { context, page, errors } = await newPage(browser, {
      id: 9001, username: 'ui_cancel_child', nickname: '撤销测试孩子', role: 'child', points: 0,
    });
    await page.goto(`${base}/pages/tasks.html`, { waitUntil: 'networkidle' });
    const card = page.locator('.task-card[data-task-id="1"]');
    await card.locator('.task-checkbox').click();
    await card.locator('.pending-cancel-btn').waitFor();
    assert.match(await card.locator('.pending-cancel-btn').textContent(), /撤销/);
    assert.equal(await card.locator('.task-checkbox.disabled').count(), 0);
    assert.equal(await page.locator('.task-card[data-task-id="2"] .pending-cancel-btn').count(), 0);
    assert.equal(await page.locator('.task-card[data-task-id="3"] .pending-cancel-btn').count(), 0);

    await card.locator('.pending-cancel-btn').click();
    await page.locator('.modal-overlay').waitFor();
    assert.equal(state.cancelCalls.length, 0);
    await page.locator('.modal-overlay [data-action="cancel"]').click();
    assert.equal(state.cancelCalls.length, 0);

    await card.locator('.pending-cancel-btn').click();
    await page.locator('.modal-overlay [data-action="confirm"]').click();
    await page.waitForFunction(() => !document.querySelector('.task-card[data-task-id="1"] .pending-cancel-btn'));
    assert.deepEqual(state.cancelCalls, [{ kind: 'task', id: 101 }]);
    assert.equal(await card.locator('.task-checkbox.disabled').count(), 0);

    await card.locator('.task-checkbox').click();
    await card.locator('.pending-cancel-btn').waitFor();
    state.conflictNextCancel = true;
    await card.locator('.pending-cancel-btn').click();
    await page.locator('.modal-overlay [data-action="confirm"]').click();
    await page.waitForFunction(() => document.body.textContent.includes('该记录已处理'));
    assert.equal(await card.locator('.pending-cancel-btn').count(), 1);
    assert.equal(await card.locator('.task-checkbox.disabled').count(), 0);
    assert.equal(state.cancelCalls.length, 2);
    assert.deepEqual(errors, []);
    await context.close();
  }

  {
    const { context, page, errors } = await newPage(browser, {
      id: 9001, username: 'ui_cancel_child', nickname: '撤销测试孩子', role: 'child', points: 0,
    });
    await page.goto(`${base}/pages/habits.html`, { waitUntil: 'networkidle' });
    const card = page.locator('.habit-card[data-habit-id="1"]');
    await card.waitFor();
    assert.match(await card.locator('.habit-streak').textContent(), /连续 5 天/);
    assert.equal(await page.locator('.badge-item.locked').count(), 1);
    await card.locator('.btn-unchecked').click();
    await card.locator('.pending-cancel-btn').waitFor();
    assert.match(await card.locator('.habit-streak').textContent(), /连续 5 天/);
    assert.equal(await card.locator('.habit-checkin-btn').isDisabled(), false);
    assert.equal(await page.locator('.badge-item.unlocked').count(), 0);

    await card.locator('.pending-cancel-btn').click();
    await page.locator('.modal-overlay [data-action="cancel"]').click();
    assert.equal(state.cancelCalls.length, 2);
    await card.locator('.pending-cancel-btn').click();
    await page.locator('.modal-overlay [data-action="confirm"]').click();
    await page.waitForFunction(() => !document.querySelector('.habit-card[data-habit-id="1"] .pending-cancel-btn'));
    assert.equal(state.cancelCalls.length, 3);
    assert.equal(await card.locator('.btn-unchecked').count(), 1);

    await card.locator('.btn-unchecked').click();
    await card.locator('.pending-cancel-btn').waitFor();
    state.conflictNextCancel = true;
    await card.locator('.pending-cancel-btn').click();
    await page.locator('.modal-overlay [data-action="confirm"]').click();
    await page.waitForFunction(() => document.body.textContent.includes('该记录已处理'));
    assert.equal(await card.locator('.pending-cancel-btn').count(), 1);
    assert.equal(await card.locator('.habit-checkin-btn').isDisabled(), false);
    assert.match(await card.locator('.habit-streak').textContent(), /连续 5 天/);
    assert.deepEqual(errors, []);
    await context.close();
  }

  {
    const { context, page, errors } = await newPage(browser, {
      id: 9002, username: 'ui_cancel_parent', nickname: '撤销测试家长', role: 'parent', points: 0,
    });
    await page.goto(`${base}/pages/review.html`, { waitUntil: 'networkidle' });
    await page.locator('#reviewTabs [data-status="cancelled"]').click();
    await page.locator('#reviewList').getByText('儿童撤销', { exact: false }).waitFor();
    assert.equal(await page.locator('#reviewList [data-act]').count(), 0);
    assert.match(await page.locator('#reviewList').textContent(), /已撤销/);
    assert.deepEqual(errors, []);
    await context.close();
  }

  console.log('网页撤销 UI 验证通过：任务、习惯、确认取消、409 刷新、连续天数保留、审核中心已撤销展示。');
} finally {
  if (browser) await browser.close();
  await new Promise((resolveClose) => server.close(resolveClose));
}

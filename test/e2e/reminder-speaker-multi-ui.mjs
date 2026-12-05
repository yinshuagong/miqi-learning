import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const frontendRoot = fileURLToPath(new URL('../../frontend', import.meta.url));
const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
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
  rules: [{
    id: 1,
    child_id: 2,
    kind: 'custom',
    title: '旧单音箱规则',
    message_template: null,
    time_of_day: '19:00',
    days_of_week: 127,
    delay_minutes: 0,
    speaker_target: 'play',
    quiet_start: '23:00',
    quiet_end: '06:00',
    starts_on: null,
    ends_on: null,
    enabled: true,
  }],
  writes: [],
};

const payload = (data, status = 200) => ({
  status,
  contentType: 'application/json',
  body: JSON.stringify(status < 400 ? { success: true, data } : {
    success: false,
    error: { code: 'TEST_ERROR', message: '测试错误' },
  }),
});

const installApiMock = async (page) => {
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api/, '');
    const method = request.method();

    if (path === '/reminders/status' && method === 'GET') {
      return route.fulfill(payload({ enabled: true, configured: true, interval_ms: 60000 }));
    }
    if (path === '/auth/children' && method === 'GET') {
      return route.fulfill(payload([{ id: 2, nickname: '米奇同学', username: 'miqi' }]));
    }
    if (path === '/tasks' && method === 'GET') return route.fulfill(payload({ tasks: [] }));
    if (path === '/habits' && method === 'GET') return route.fulfill(payload({ habits: [] }));
    if (path === '/reminders/instances' && method === 'GET') return route.fulfill(payload({ instances: [] }));
    if (path === '/reminders/rules' && method === 'GET') return route.fulfill(payload({ rules: state.rules }));
    if (path === '/reminders/rules' && method === 'POST') {
      const body = request.postDataJSON();
      state.writes.push({ method, body });
      const rule = { id: Date.now(), ...body };
      state.rules.unshift(rule);
      return route.fulfill(payload({ rule }, 201));
    }
    if (/^\/reminders\/rules\/\d+$/.test(path) && method === 'PUT') {
      const body = request.postDataJSON();
      state.writes.push({ method, body });
      const id = Number(path.split('/').at(-1));
      state.rules = state.rules.map((rule) => rule.id === id ? { ...rule, ...body } : rule);
      const rule = state.rules.find((item) => item.id === id);
      return route.fulfill(payload({ rule }));
    }
    return route.fulfill(payload({}));
  });
};

let browser;
try {
  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.addInitScript(() => {
    localStorage.setItem('miqi_token', 'ui-test-token');
    localStorage.setItem('miqi_user', JSON.stringify({
      id: 1, username: 'ui_parent', nickname: '测试家长', role: 'parent',
    }));
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().includes('favicon')) errors.push(message.text());
  });
  await installApiMock(page);
  await page.goto(`${base}/pages/reminders.html`, { waitUntil: 'networkidle' });

  const play = page.locator('input[name="ruleSpeaker"][value="play"]');
  const touchscreen = page.locator('input[name="ruleSpeaker"][value="touchscreen"]');
  const custom = page.locator('input[name="ruleSpeaker"][value="media_player.custom"]');

  await page.locator('[data-action="edit"][data-id="1"]').click();
  assert.equal(await play.isChecked(), true);
  assert.equal(await touchscreen.isChecked(), false);
  await page.locator('#btnCancelEdit').click();

  await page.locator('#btnNewRule').click();
  assert.equal(await page.locator('input[name="ruleSpeaker"]').count(), 3);
  assert.match(await page.locator('#ruleFormCard').textContent(), /不代表设备已接入或在线/);
  assert.equal(await page.locator('#entityGroup').isHidden(), true);
  const weekdayInputs = page.locator('input[name="ruleDays"]');
  const weekdayValues = await weekdayInputs.evaluateAll(
    (inputs) => inputs.map((input) => Number(input.value)),
  );
  assert.deepEqual(weekdayValues, [2, 4, 8, 16, 32, 64, 1]);
  for (let index = 0; index < await weekdayInputs.count(); index += 1) {
    const input = weekdayInputs.nth(index);
    if (await input.isChecked()) await input.uncheck();
  }
  await page.locator('input[name="ruleDays"][value="1"]').check();
  await page.locator('#ruleTitle').fill('周日提醒');
  await Promise.all([
    page.waitForResponse((response) => response.url().endsWith('/api/reminders/rules') && response.request().method() === 'POST'),
    page.locator('#btnSaveRule').click(),
  ]);
  assert.equal(state.writes.at(-1).body.days_of_week, 1);
  await page.locator('#btnNewRule').click();
  await play.check();
  await touchscreen.check();
  await page.locator('#ruleTitle').fill('双音箱提醒');
  await Promise.all([
    page.waitForResponse((response) => response.url().endsWith('/api/reminders/rules') && response.request().method() === 'POST'),
    page.locator('#btnSaveRule').click(),
  ]);
  assert.deepEqual(state.writes.at(-1).body.speaker_targets, ['play', 'touchscreen']);
  assert.equal(state.writes.at(-1).body.speaker_target, 'play');
  await page.locator('.reminder-item-title', { hasText: '双音箱提醒' }).waitFor();
  assert.match(await page.locator('.reminder-item', { hasText: '双音箱提醒' }).textContent(), /小爱音箱 Play、触屏小爱音箱/);

  const createdId = state.rules.find((rule) => rule.title === '双音箱提醒').id;
  await page.locator(`[data-action="edit"][data-id="${createdId}"]`).click();
  assert.equal(await play.isChecked(), true);
  assert.equal(await touchscreen.isChecked(), true);
  await touchscreen.uncheck();
  await custom.check();
  assert.equal(await page.locator('#entityGroup').isVisible(), true);
  await page.locator('#ruleEntity').fill('media_player.study_room');
  await Promise.all([
    page.waitForResponse((response) => response.url().endsWith(`/api/reminders/rules/${createdId}`) && response.request().method() === 'PUT'),
    page.locator('#btnSaveRule').click(),
  ]);
  assert.deepEqual(state.writes.at(-1).body.speaker_targets, ['play', 'media_player.study_room']);

  await page.locator(`[data-action="edit"][data-id="${createdId}"]`).click();
  await play.uncheck();
  await custom.uncheck();
  const writeCount = state.writes.length;
  await page.locator('#btnSaveRule').click();
  await page.waitForFunction(() => document.body.textContent.includes('请至少选择一个播报设备'));
  assert.equal(state.writes.length, writeCount);
  assert.deepEqual(errors, []);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: 'networkidle' });
  const compactMetrics = await page.evaluate(() => {
    const items = [...document.querySelectorAll('.reminder-item')];
    const actions = [...document.querySelectorAll('.reminder-actions button')].slice(0, 3);
    const filter = document.querySelector('#childFilter');
    return {
      scrollWidth: document.documentElement.scrollWidth,
      itemHeights: items.map((item) => item.getBoundingClientRect().height),
      visibleItems: items.filter((item) => item.getBoundingClientRect().bottom <= window.innerHeight).length,
      actionTops: actions.map((button) => button.getBoundingClientRect().top),
      actionHeights: actions.map((button) => button.getBoundingClientRect().height),
      actionWidths: actions.map((button) => button.getBoundingClientRect().width),
      actionHitHeights: actions.map((button) => {
        const style = getComputedStyle(button, '::after');
        return button.getBoundingClientRect().height - parseFloat(style.top) - parseFloat(style.bottom);
      }),
      filterWidth: filter.getBoundingClientRect().width,
      refreshHeight: document.querySelector('#btnRefreshRecords').getBoundingClientRect().height,
    };
  });
  assert.ok(compactMetrics.scrollWidth <= 390, '390px 提醒页不应横向溢出');
  assert.ok(compactMetrics.itemHeights.every((height) => height < 220), '单条提醒应保持紧凑');
  assert.ok(compactMetrics.visibleItems >= 2, '首屏至少展示两条提醒');
  assert.equal(new Set(compactMetrics.actionTops).size, 1, '移动端操作按钮应在同一行');
  assert.ok(compactMetrics.actionHeights.every((height) => height <= 34), '操作按钮视觉高度应紧凑');
  assert.ok(compactMetrics.actionWidths.every((width) => width <= 52), '操作按钮宽度应紧凑');
  assert.ok(compactMetrics.actionHitHeights.every((height) => height >= 44), '操作按钮触控高度不低于 44px');
  assert.ok(compactMetrics.filterWidth <= 120, '孩子筛选应保持紧凑');
  assert.ok(compactMetrics.refreshHeight <= 46, '刷新按钮文字不应换行');
  const screenshotPath = join(tmpdir(), 'miqi-reminders-compact-390.png');
  await page.screenshot({ path: screenshotPath, fullPage: true });

  for (const width of [360, 430]) {
    await page.setViewportSize({ width, height: 844 });
    const metrics = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      maxItemHeight: Math.max(...[...document.querySelectorAll('.reminder-item')].map((item) => item.getBoundingClientRect().height)),
    }));
    assert.ok(metrics.scrollWidth <= width, `${width}px 提醒页不应横向溢出`);
    assert.ok(metrics.maxItemHeight < 220, `${width}px 单条提醒应保持紧凑`);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#btnNewRule').click();
  const formMetrics = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('.form-actions button')];
    return {
      scrollWidth: document.documentElement.scrollWidth,
      actionTops: buttons.map((button) => button.getBoundingClientRect().top),
      actionHeights: buttons.map((button) => button.getBoundingClientRect().height),
    };
  });
  assert.ok(formMetrics.scrollWidth <= 390, '移动端提醒表单不应横向溢出');
  assert.equal(new Set(formMetrics.actionTops).size, 1, '移动端表单操作按钮应在同一行');
  assert.ok(formMetrics.actionHeights.every((height) => height >= 44), '表单按钮触控高度不低于 44px');
  assert.deepEqual(errors, []);
  await context.close();
  console.log(`多设备提醒页面验证通过：新建、编辑回显、自定义设备、空选择校验、旧规则兼容、移动端紧凑布局；截图：${screenshotPath}`);
} finally {
  if (browser) await browser.close();
  server.closeAllConnections();
  await new Promise((resolveClose) => server.close(resolveClose));
}

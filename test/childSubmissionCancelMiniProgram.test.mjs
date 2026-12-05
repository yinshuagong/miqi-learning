import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = fs.readFileSync(new URL('../miniprogram/pages/checkin/checkin.js', import.meta.url), 'utf8');
const wxml = fs.readFileSync(new URL('../miniprogram/pages/checkin/checkin.wxml', import.meta.url), 'utf8');
const api = {};
const ui = {};
let definition;

vm.runInNewContext(source, {
  Page(value) { definition = value; },
  require(path) {
    if (path.endsWith('/request')) return api;
    if (path.endsWith('/ui')) return ui;
    if (path.endsWith('/format')) {
      return { todayStr: () => '2026-11-26', dateTime: () => '08:00', shortDate: () => '11-26' };
    }
    return {};
  },
  getApp() { return { globalData: {}, setUser() {} }; },
  wx: {},
  console,
});

const createPage = () => {
  const page = { data: structuredClone(definition.data) };
  page.setData = (patch, callback) => {
    Object.assign(page.data, patch);
    callback?.();
  };
  for (const [name, value] of Object.entries(definition)) {
    if (typeof value === 'function') page[name] = value.bind(page);
  }
  return page;
};

test('小程序撤销入口绑定记录 ID 且审核状态不显示操作按钮', () => {
  assert.equal(typeof definition.cancelSubmission, 'function');
  assert.equal((wxml.match(/bindtap="cancelSubmission"/g) || []).length, 2);
  assert.match(wxml, /data-kind="task" data-id="{{item\.id}}"/);
  assert.match(wxml, /data-kind="habit" data-id="{{item\.id}}"/);
  assert.match(wxml, /wx:if="\{\{item\.status === 'approved'\}\}"/);
  assert.doesNotMatch(wxml, /item\.status === 'cancelled'[^\n]*data-action/);
});

test('待审核记录计入每日额度但未满额时仍可继续提交', async () => {
  api.get = async (path) => {
    if (path === '/tasks') {
      return [{
        id: 1,
        title: '阅读',
        today_count: 1,
        pending_count: 1,
        pending_records: [{ id: 11, created_at: '2026-11-26T08:00:00' }],
        daily_limit: 3,
      }];
    }
    return {
      habits: [{
        id: 2,
        name: '早睡',
        today_count: 1,
        pending_count: 1,
        pending_records: [{ id: 22, created_at: '2026-11-26T08:00:00' }],
        daily_limit: 3,
      }],
    };
  };
  const page = createPage();
  await page.loadTasks();
  assert.equal(page.data.tasks[0].full, false);
  assert.equal(page.data.tasks[0].pendingRecords[0].id, 11);
  await page.loadHabits();
  assert.equal(page.data.habits[0].full, false);
  assert.equal(page.data.habits[0].pendingRecords[0].id, 22);

  api.get = async (path) => (path === '/tasks'
    ? [{ id: 1, today_count: 1, pending_count: 1, daily_limit: 2 }]
    : { habits: [{ id: 2, today_count: 2, pending_count: 0, daily_limit: 2 }] });
  await page.loadTasks();
  assert.equal(page.data.tasks[0].full, true);
  await page.loadHabits();
  assert.equal(page.data.habits[0].full, true);
  assert.match(wxml, /wx:if="\{\{!item\.full\}\}"\s+class="btn btn-sm btn-green"/);
});

test('小程序撤销需要确认，冲突后刷新对应列表', async () => {
  const calls = [];
  const loads = [];
  ui.confirm = async () => false;
  ui.loading = () => {};
  ui.hideLoading = () => {};
  ui.toast = () => {};
  ui.errMsg = () => {};
  api.post = async (...args) => { calls.push(args); };
  api.get = async (path) => {
    loads.push(path);
    return path === '/tasks' ? [] : { habits: [] };
  };
  const page = createPage();
  const event = { currentTarget: { dataset: { kind: 'habit', id: '55' } } };
  await page.cancelSubmission(event);
  assert.equal(calls.length, 0);

  ui.confirm = async () => true;
  await page.cancelSubmission(event);
  assert.equal(calls[0][0], '/reviews/habit/55/cancel');
  assert.deepEqual(Object.keys(calls[0][1]), []);
  assert.equal(loads.filter((path) => path === '/habits').length, 1);

  api.post = async () => {
    const error = new Error('已处理');
    error.status = 409;
    throw error;
  };
  await page.cancelSubmission(event);
  assert.equal(loads.filter((path) => path === '/habits').length, 2);
});

import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';

const source = fs.readFileSync(new URL('../miniprogram/pages/reminders/reminders.js', import.meta.url), 'utf8');
const wxml = fs.readFileSync(new URL('../miniprogram/pages/reminders/reminders.wxml', import.meta.url), 'utf8');
const app = JSON.parse(fs.readFileSync(new URL('../miniprogram/app.json', import.meta.url), 'utf8'));
let definition;

vm.runInNewContext(source, {
  Page(value) { definition = value; },
  require() { return {}; },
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

test('小程序提醒页已注册且所有事件处理器存在', () => {
  assert.ok(app.pages.includes('pages/reminders/reminders'));
  const handlers = [...wxml.matchAll(/bind(?:tap|change|input|submit)="([^"]+)"/g)].map((match) => match[1]);
  assert.ok(handlers.length > 0);
  for (const handler of handlers) assert.equal(typeof definition[handler], 'function', handler);
});

test('小程序说明和记录支持双向审核提醒及审核结果类型', () => {
  assert.match(source, /review_result: '审核结果'/);
  assert.match(wxml, /孩子提交后提醒家长，家长通过或拒绝后提醒孩子/);
  assert.match(wxml, /分别等待 2 分钟合并/);
});

test('新建提醒默认静默时间为 23:00 到 06:00', () => {
  const page = createPage();
  assert.equal(page.data.form.quiet_start, '23:00');
  assert.equal(page.data.form.quiet_end, '06:00');
});

test('小程序重复日期采用周日=1、周一=2 的位值', () => {
  const page = createPage();
  assert.deepEqual(page.data.dayOptions.map((item) => item.value), [2, 4, 8, 16, 32, 64, 1]);
  page.onDaysChange({ detail: { value: ['1'] } });
  assert.equal(page.data.form.days_of_week, 1);
  assert.deepEqual(Array.from(page.data.dayOptions.filter((item) => item.checked), (item) => item.value), [1]);
});

test('编辑自定义 HA 设备时显示实体输入框', () => {
  const page = createPage();
  page.data.rules = [{
    id: 1,
    title: '测试',
    kind: 'custom',
    source_id: null,
    time_of_day: '19:00:00',
    days_of_week: 127,
    delay_minutes: 0,
    speaker_target: 'media_player.xiaoai',
    quiet_start: '21:00:00',
    quiet_end: '08:00:00',
    enabled: true,
  }];
  page.openEdit({ currentTarget: { dataset: { id: 1 } } });
  assert.equal(page.data.form.speaker_target, 'media_player.custom');
  assert.equal(page.data.form.entity, 'media_player.xiaoai');
  assert.equal(page.data.speakerIndex, 2);
});

import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { pool } from '../backend/src/config/database.js';
import reviewController from '../backend/src/controllers/reviewController.js';

const originalConnect = pool.connect;
const originalQuery = pool.query;
const originalReminderEnabled = process.env.REMINDER_ENABLED;

const fakeClient = (handler) => ({
  async query(sql, params) {
    return handler(sql, params) || { rows: [], rowCount: 1 };
  },
  release() {},
});

const responseRecorder = () => {
  const state = {};
  return {
    state,
    status(code) { state.status = code; return this; },
    json(value) { state.body = value; return this; },
  };
};

const reviewRule = {
  id: 7,
  parent_id: 2,
  delay_minutes: 5,
  message_template: null,
  title: '审核提醒',
  quiet_start: '00:00',
  quiet_end: '00:00',
  speaker_target: 'play',
};

afterEach(() => {
  pool.connect = originalConnect;
  pool.query = originalQuery;
  if (originalReminderEnabled === undefined) delete process.env.REMINDER_ENABLED;
  else process.env.REMINDER_ENABLED = originalReminderEnabled;
});

test('任务审核通过会取消提交提醒并生成通过结果提醒', async () => {
  process.env.REMINDER_ENABLED = 'true';
  const statements = [];
  pool.query = async () => ({ rows: [], rowCount: 1 });
  pool.connect = async () => fakeClient((sql, params) => {
    statements.push({ sql, params });
    if (sql.includes('FROM task_completions tc JOIN tasks')) {
      return { rows: [{ id: 41, task_id: 5, child_id: 8, status: 'pending', points: 6, title: '阅读', child_name: '米奇' }] };
    }
    if (sql.includes('SELECT id FROM parent_children')) return { rows: [{ id: 1 }] };
    if (sql.includes('SELECT * FROM reminder_rules')) return { rows: [reviewRule] };
    if (sql.includes('INSERT INTO reminder_instances')) return { rows: [{ id: 91 }] };
    if (sql.includes('SELECT points FROM users')) return { rows: [{ points: 10 }] };
    return { rows: [], rowCount: 1 };
  });

  const res = responseRecorder();
  await reviewController.approveReview(
    { params: { kind: 'task', id: '41' }, user: { id: 2, username: 'parent', nickname: '家长' } },
    res,
    (error) => { throw error; },
  );

  assert.equal(res.state.body.data.status, 'approved');
  const cancellation = statements.find(({ sql, params }) => sql.includes("SET status = 'cancelled'") && params[1] === 'review');
  assert.deepEqual(cancellation.params, [8, 'review', 41]);
  const insert = statements.find(({ sql }) => sql.includes('INSERT INTO reminder_instances'));
  assert.equal(insert.params[6], '米奇，任务「阅读」审核通过，本次一共获得 6 积分，总共剩余 16 积分');
  assert.equal(insert.params[8], 'approved');
  assert.match(insert.params[9], /^review_result:task:41:/);
  assert.equal(insert.params[10], 6);
  assert.equal(insert.params[11], 16);
  const ledgerIndex = statements.findIndex(({ sql }) => sql.includes('INSERT INTO point_ledger'));
  const reminderIndex = statements.findIndex(({ sql }) => sql.includes('INSERT INTO reminder_instances'));
  assert.ok(ledgerIndex >= 0 && ledgerIndex < reminderIndex);
});

test('习惯审核通过播报包含基础积分、徽章奖励和最终余额', async () => {
  process.env.REMINDER_ENABLED = 'true';
  const statements = [];
  let balanceReads = 0;
  pool.query = async () => ({ rows: [], rowCount: 1 });
  pool.connect = async () => fakeClient((sql, params) => {
    statements.push({ sql, params });
    if (sql.includes('FROM habit_checkins hc JOIN habits')) {
      return { rows: [{ id: 45, habit_id: 6, child_id: 8, status: 'pending', points: 5, name: '饭前洗手', child_name: '米奇' }] };
    }
    if (sql.includes('SELECT id FROM parent_children')) return { rows: [{ id: 1 }] };
    if (sql.includes('SELECT points FROM users')) {
      balanceReads += 1;
      return { rows: [{ points: balanceReads === 1 ? 10 : 15 }] };
    }
    if (sql.includes('SELECT DISTINCT checkin_date')) return { rows: [{ checkin_date: new Date() }] };
    if (sql.includes('SELECT * FROM badges')) {
      // 只有习惯连续打卡类型返回夹具徽章；宠物等级类返回空，避免同一夹具被两类条件重复命中
      return { rows: params[0] === 'habit_streak' ? [{ id: 3, name: '坚持三天', description: '', icon: '', points_reward: 20 }] : [] };
    }
    if (sql.includes('INSERT INTO user_badges')) return { rows: [{ id: 9 }], rowCount: 1 };
    if (sql.includes('SELECT * FROM reminder_rules')) return { rows: [reviewRule] };
    if (sql.includes('INSERT INTO reminder_instances')) return { rows: [{ id: 95 }] };
    return { rows: [], rowCount: 1 };
  });

  const res = responseRecorder();
  await reviewController.approveReview(
    { params: { kind: 'habit', id: '45' }, user: { id: 2, username: 'parent', nickname: '家长' } },
    res,
    (error) => { throw error; },
  );

  assert.equal(res.state.body.data.status, 'approved');
  assert.equal(res.state.body.data.points_earned, 5);
  assert.equal(res.state.body.data.badge_points_earned, 20);
  assert.equal(res.state.body.data.total_points, 35);
  const insert = statements.find(({ sql }) => sql.includes('INSERT INTO reminder_instances'));
  assert.equal(insert.params[6], '米奇，习惯「饭前洗手」审核通过，本次一共获得 25 积分，总共剩余 35 积分');
  assert.equal(insert.params[10], 25);
  assert.equal(insert.params[11], 35);
});

test('拒绝习惯审核会生成未通过结果提醒，不影响日常习惯提醒', async () => {
  process.env.REMINDER_ENABLED = 'true';
  const statements = [];
  pool.query = async () => ({ rows: [], rowCount: 1 });
  pool.connect = async () => fakeClient((sql, params) => {
    statements.push({ sql, params });
    if (sql.includes('FROM habit_checkins r')) {
      return { rows: [{ id: 42, child_id: 8, status: 'pending', source_id: 6, business_date: '2026-11-26', source_name: '饭前洗手', child_name: '米奇' }] };
    }
    if (sql.includes('SELECT id FROM parent_children')) return { rows: [{ id: 1 }] };
    if (sql.includes('SELECT s.is_active')) return { rows: [] };
    if (sql.includes('SELECT * FROM reminder_rules')) return { rows: [reviewRule] };
    if (sql.includes('INSERT INTO reminder_instances')) return { rows: [{ id: 92 }] };
    return { rows: [], rowCount: 1 };
  });

  const res = responseRecorder();
  await reviewController.rejectReview(
    { params: { kind: 'habit', id: '42' }, user: { id: 2, username: 'parent', nickname: '家长' } },
    res,
    (error) => { throw error; },
  );

  assert.equal(res.state.body.data.status, 'rejected');
  assert.equal(statements.some(({ sql }) => sql.includes('SELECT s.is_active')), false);
  const insert = statements.find(({ sql }) => sql.includes('INSERT INTO reminder_instances'));
  assert.equal(insert.params[6], '米奇，习惯「饭前洗手」审核未通过');
  assert.equal(insert.params[8], 'rejected');
  assert.match(insert.params[9], /^review_result:habit:42:/);
});

test('拒绝任务审核会恢复日常任务提醒并生成未通过结果提醒', async () => {
  process.env.REMINDER_ENABLED = 'true';
  const statements = [];
  pool.query = async () => ({ rows: [], rowCount: 1 });
  pool.connect = async () => fakeClient((sql, params) => {
    statements.push({ sql, params });
    if (sql.includes('FROM task_completions r')) {
      return { rows: [{ id: 44, child_id: 8, status: 'pending', source_id: 5, business_date: '2026-11-26', source_name: '阅读', child_name: '米奇' }] };
    }
    if (sql.includes('SELECT id FROM parent_children')) return { rows: [{ id: 1 }] };
    if (sql.includes('SELECT s.is_active')) {
      return { rows: [{ is_active: true, scheduled_date: null, end_date: null, has_active_record: false }] };
    }
    if (sql.includes('FROM reminder_instances i')) {
      return { rows: [{ id: 90, quiet_start: '00:00', quiet_end: '00:00', starts_on: null, ends_on: null }] };
    }
    if (sql.includes('SELECT * FROM reminder_rules')) return { rows: [reviewRule] };
    if (sql.includes('INSERT INTO reminder_instances')) return { rows: [{ id: 94 }] };
    return { rows: [], rowCount: 1 };
  });

  const res = responseRecorder();
  await reviewController.rejectReview(
    { params: { kind: 'task', id: '44' }, user: { id: 2, username: 'parent', nickname: '家长' } },
    res,
    (error) => { throw error; },
  );

  assert.equal(res.state.body.data.status, 'rejected');
  assert.ok(statements.some(({ sql }) => sql.includes('has_active_record')));
  assert.ok(statements.some(({ sql }) => sql.includes("SET status = 'pending'")));
  const insert = statements.find(({ sql }) => sql.includes('INSERT INTO reminder_instances'));
  assert.equal(insert.params[6], '米奇，任务「阅读」审核未通过');
  assert.equal(insert.params[8], 'rejected');
});

test('家长撤销审核会取消未投递结果提醒并重新生成提交提醒', async () => {
  process.env.REMINDER_ENABLED = 'true';
  const statements = [];
  pool.query = async () => ({ rows: [], rowCount: 1 });
  pool.connect = async () => fakeClient((sql, params) => {
    statements.push({ sql, params });
    if (sql.includes('FROM task_completions tc JOIN tasks')) {
      return { rows: [{ id: 43, child_id: 8, points_earned: 0, status: 'approved', title: '口算' }] };
    }
    if (sql.includes('SELECT id FROM parent_children')) return { rows: [{ id: 1 }] };
    if (sql.includes('SELECT nickname FROM users')) return { rows: [{ nickname: '米奇' }] };
    if (sql.includes('SELECT * FROM reminder_rules')) return { rows: [reviewRule] };
    if (sql.includes('INSERT INTO reminder_instances')) return { rows: [{ id: 93 }] };
    return { rows: [], rowCount: 1 };
  });

  const res = responseRecorder();
  await reviewController.revertReview(
    { params: { kind: 'task', id: '43' }, user: { id: 2, username: 'parent', nickname: '家长' } },
    res,
    (error) => { throw error; },
  );

  assert.equal(res.state.body.data.status, 'pending');
  const cancellation = statements.find(({ sql, params }) => sql.includes("SET status = 'cancelled'") && params[1] === 'review_result');
  assert.deepEqual(cancellation.params, [8, 'review_result', 43]);
  const insert = statements.find(({ sql }) => sql.includes('INSERT INTO reminder_instances'));
  assert.match(insert.params.at(-1), /^review:task:43:/);
  assert.doesNotMatch(insert.sql, /review_status/);
});

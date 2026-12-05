import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { pool } from '../backend/src/config/database.js';
import reviewController from '../backend/src/controllers/reviewController.js';
import { checkinHabit, unlockHabitBadges } from '../backend/src/controllers/habitController.js';

const originalConnect = pool.connect;
const originalQuery = pool.query;
const originalReminderEnabled = process.env.REMINDER_ENABLED;

const fakeClient = (handler) => ({
  async query(sql, params) {
    return handler(sql, params) || { rows: [], rowCount: 0 };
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

const cancelRequest = (kind = 'task', recordId = 41) => ({
  params: { kind, id: String(recordId) },
  user: { id: 7, nickname: '米奇', username: 'child' },
});

afterEach(() => {
  pool.connect = originalConnect;
  pool.query = originalQuery;
  if (originalReminderEnabled === undefined) delete process.env.REMINDER_ENABLED;
  else process.env.REMINDER_ENABLED = originalReminderEnabled;
});

test('儿童撤销自己的待审核任务会锁定记录、取消提醒并写审计', async () => {
  process.env.REMINDER_ENABLED = 'true';
  const statements = [];
  const audits = [];
  pool.query = async (sql, params) => {
    audits.push({ sql, params });
    return { rows: [], rowCount: 1 };
  };
  pool.connect = async () => fakeClient((sql, params) => {
    statements.push({ sql, params });
    if (sql.includes('FOR UPDATE OF r')) {
      return { rows: [{ id: 41, child_id: 7, status: 'pending', source_id: 5, business_date: '2026-11-26', nickname: '米奇' }] };
    }
    if (sql.includes('SELECT s.is_active')) {
      return { rows: [{ is_active: true, has_active_record: false, scheduled_date: null, end_date: null }] };
    }
    return { rows: [], rowCount: 1 };
  });

  const res = responseRecorder();
  let nextError;
  await reviewController.cancelSubmission(cancelRequest(), res, (error) => { nextError = error; });

  assert.equal(nextError, undefined);
  assert.equal(res.state.body.data.status, 'cancelled');
  const select = statements.find(({ sql }) => sql.includes('FOR UPDATE OF r'));
  assert.deepEqual(select.params, [41, 7]);
  assert.match(select.sql, /r\.id = \$1 AND r\.child_id = \$2/);
  const update = statements.find(({ sql }) => sql.includes("SET status = 'cancelled'"));
  assert.deepEqual(update.params, [41]);
  assert.ok(statements.some(({ sql }) => sql.includes("SET status = 'cancelled', updated_at = NOW()")));
  assert.ok(statements.some(({ sql }) => sql.includes('has_active_record')));
  assert.ok(statements.some(({ sql }) => sql.includes('INSERT INTO notifications')));
  assert.equal(audits.length, 1);
  assert.deepEqual(audits[0].params.slice(0, 5), [7, '米奇', 'cancel', 'review_task', 41]);
});

test('重复撤销已取消记录保持幂等且不重复通知或写审计', async () => {
  process.env.REMINDER_ENABLED = 'false';
  const statements = [];
  const audits = [];
  pool.query = async (sql, params) => {
    audits.push({ sql, params });
    return { rows: [] };
  };
  pool.connect = async () => fakeClient((sql, params) => {
    statements.push({ sql, params });
    if (sql.includes('FOR UPDATE OF r')) {
      return { rows: [{ id: 41, child_id: 7, status: 'cancelled', source_id: 5, business_date: '2026-11-26', nickname: '米奇' }] };
    }
    return { rows: [] };
  });

  const res = responseRecorder();
  await reviewController.cancelSubmission(cancelRequest('habit'), res, (error) => { throw error; });

  assert.equal(res.state.body.data.already_cancelled, true);
  assert.equal(statements.some(({ sql }) => sql.includes("SET status = 'cancelled'")), false);
  assert.equal(statements.some(({ sql }) => sql.includes('INSERT INTO notifications')), false);
  assert.equal(audits.length, 0);
});

test('儿童不能撤销已通过记录，返回 409 并回滚', async () => {
  process.env.REMINDER_ENABLED = 'false';
  const statements = [];
  pool.query = async () => ({ rows: [] });
  pool.connect = async () => fakeClient((sql) => {
    statements.push(sql);
    if (sql.includes('FOR UPDATE OF r')) {
      return { rows: [{ id: 41, child_id: 7, status: 'approved', source_id: 5, business_date: '2026-11-26', nickname: '米奇' }] };
    }
    return { rows: [] };
  });

  const res = responseRecorder();
  let nextError;
  await reviewController.cancelSubmission(cancelRequest(), res, (error) => { nextError = error; });

  assert.equal(nextError.statusCode, 409);
  assert.equal(nextError.code, 'SUBMISSION_ALREADY_PROCESSED');
  assert.equal(res.state.body, undefined);
  assert.ok(statements.includes('ROLLBACK'));
});

test('不存在或不属于当前儿童的记录返回 404', async () => {
  process.env.REMINDER_ENABLED = 'false';
  pool.query = async () => ({ rows: [] });
  pool.connect = async () => fakeClient(() => ({ rows: [] }));
  const res = responseRecorder();
  let nextError;
  await reviewController.cancelSubmission(cancelRequest(), res, (error) => { nextError = error; });
  assert.equal(nextError.statusCode, 404);
  assert.equal(res.state.body, undefined);
});

test('习惯徽章通过冲突插入只发放一次奖励', async () => {
  const statements = [];
  const client = fakeClient((sql, params) => {
    statements.push({ sql, params });
    if (sql.includes('SELECT * FROM badges')) {
      return { rows: [
        { id: 3, name: '坚持三天', description: '', icon: '🏅', points_reward: 20 },
        { id: 4, name: '坚持七天', description: '', icon: '🏆', points_reward: 30 },
      ] };
    }
    if (sql.includes('INSERT INTO user_badges')) {
      return params[1] === 3 ? { rows: [{ id: 9 }], rowCount: 1 } : { rows: [], rowCount: 0 };
    }
    if (sql.includes('SELECT points FROM users')) return { rows: [{ points: 100 }] };
    if (sql.includes('UPDATE users SET points')) return { rows: [], rowCount: 1 };
    return { rows: [], rowCount: 1 };
  });

  const result = await unlockHabitBadges(client, 7, 5, 7);

  assert.equal(result.points_earned, 20);
  assert.deepEqual(result.new_badges.map((badge) => badge.id), [3]);
  assert.equal(statements.filter(({ sql }) => sql.includes('INSERT INTO point_ledger')).length, 1);
  assert.match(statements.find(({ sql }) => sql.includes('INSERT INTO user_badges')).sql, /ON CONFLICT \(child_id, badge_id\) DO NOTHING/);
});

test('提交习惯打卡只创建待审核记录，不提前发放徽章或取消日常提醒', async () => {
  process.env.REMINDER_ENABLED = 'true';
  const statements = [];
  pool.connect = async () => fakeClient((sql, params) => {
    statements.push({ sql, params });
    if (sql.includes('FROM habits h')) {
      return { rows: [{ id: 5, name: '睡前刷牙', points: 10, daily_limit: 3, is_active: true }] };
    }
    if (sql.includes('SELECT COUNT(*) AS cnt FROM habit_checkins')) return { rows: [{ cnt: '0' }] };
    if (sql.includes('INSERT INTO habit_checkins')) return { rows: [{ id: 55 }] };
    if (sql.includes('SELECT nickname FROM users')) return { rows: [{ nickname: '米奇' }] };
    return { rows: [], rowCount: 1 };
  });

  const res = responseRecorder();
  let nextError;
  await checkinHabit({ params: { id: '5' }, user: { id: 7 } }, res, (error) => { nextError = error; });

  assert.equal(nextError, undefined);
  assert.equal(res.state.body.data.record_id, 55);
  assert.deepEqual(res.state.body.data.new_badges, []);
  assert.equal(res.state.body.data.points_earned, 0);
  assert.equal(statements.some(({ sql }) => sql.includes('INSERT INTO user_badges')), false);
  assert.equal(statements.some(({ sql }) => sql.includes('INSERT INTO point_ledger')), false);
  assert.equal(statements.some(({ sql }) => sql.includes("SET status = 'cancelled'")), false);
});

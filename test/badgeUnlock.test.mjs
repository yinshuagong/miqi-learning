// 徽章解锁：4 类非习惯条件（答题数/完成任务/错题攻克/宠物等级）的指标统计与解锁发放
// 本地没有 PostgreSQL，用记录型假 client 跑真实控制器与 badgeService，断言 SQL、参数与返回
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { pool } from '../backend/src/config/database.js';
import { unlockBadges, getBadgeMetric } from '../backend/src/services/badgeService.js';
import questionController from '../backend/src/controllers/questionController.js';
import checkinController from '../backend/src/controllers/checkinController.js';

const originalConnect = pool.connect;
const originalQuery = pool.query;

const fakeClient = (handler) => ({
  async query(sql, params) {
    return handler(String(sql), params) || { rows: [], rowCount: 0 };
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

afterEach(() => {
  pool.connect = originalConnect;
  pool.query = originalQuery;
});

test('指标统计：4 类条件分别按明细/宠物表计数', async () => {
  const seen = [];
  const client = fakeClient((sql, params) => {
    seen.push({ sql, params });
    if (sql.includes('FROM question_attempts')) return { rows: [{ value: 12 }] };
    if (sql.includes('FROM task_completions')) return { rows: [{ value: 3 }] };
    if (sql.includes('FROM wrong_questions')) return { rows: [{ value: 2 }] };
    if (sql.includes('FROM pets')) return { rows: [{ value: 4 }] };
    return { rows: [] };
  });

  assert.equal(await getBadgeMetric(client, 7, 'questions_answered'), 12);
  assert.equal(await getBadgeMetric(client, 7, 'tasks_completed'), 3);
  assert.equal(await getBadgeMetric(client, 7, 'wrong_questions_mastered'), 2);
  assert.equal(await getBadgeMetric(client, 7, 'pet_level'), 4);
  assert.equal(await getBadgeMetric(client, 7, 'habit_streak'), 0);
  assert.equal(seen.length, 4);
  assert.ok(seen.every(({ params }) => params[0] === 7));
});

test('unlockBadges：按类型解锁达标徽章，已拥有不重复发积分', async () => {
  const statements = [];
  const client = fakeClient((sql, params) => {
    statements.push({ sql, params });
    if (sql.includes('SELECT * FROM badges')) {
      // 模拟数据库按 requirement_type / requirement_value 过滤后的结果
      if (params[0] !== 'tasks_completed') return { rows: [] };
      return { rows: [
        { id: 6, name: '任务小能手', description: '', icon: '✓', points_reward: 20 },
        { id: 9, name: '任务达人', description: '', icon: '★', points_reward: 30 },
      ] };
    }
    if (sql.includes('INSERT INTO user_badges')) {
      // 第二个徽章已拥有（冲突跳过），只解锁第一个
      return params[1] === 6 ? { rows: [{ id: 11 }], rowCount: 1 } : { rows: [], rowCount: 0 };
    }
    if (sql.includes('SELECT points FROM users')) return { rows: [{ points: 100 }] };
    return { rows: [], rowCount: 1 };
  });

  const result = await unlockBadges(client, 7, [{ type: 'tasks_completed', value: 20 }]);
  assert.deepEqual(result.new_badges.map((b) => b.id), [6]);
  assert.equal(result.points_earned, 20);
  assert.equal(result.total, 120);

  const badgeQuery = statements.find(({ sql }) => sql.includes('SELECT * FROM badges'));
  assert.deepEqual(badgeQuery.params, ['tasks_completed', 20, 7]);
  assert.match(badgeQuery.sql, /parent_children WHERE child_id = \$3/);
  assert.equal(statements.filter(({ sql }) => sql.includes('INSERT INTO point_ledger')).length, 1);
  assert.equal(statements.filter(({ sql }) => sql.includes('INSERT INTO user_badges')).length, 2);
});

test('unlockBadges：未知条件类型直接忽略，不查库', async () => {
  const statements = [];
  const client = fakeClient((sql, params) => { statements.push({ sql, params }); return { rows: [] }; });
  const result = await unlockBadges(client, 7, [{ type: 'unknown_type', value: 1 }]);
  assert.deepEqual(result.new_badges, []);
  assert.equal(result.points_earned, 0);
  assert.equal(statements.length, 0);
});

test('答题提交：累计答题数达标解锁 questions_answered 徽章并返回积分', async () => {
  const statements = [];
  pool.connect = async () => fakeClient((sql, params) => {
    statements.push({ sql, params });
    if (sql.includes('FROM questions') && sql.includes('FOR UPDATE')) {
      return { rows: [{ id: 5, type: 'single_choice', content: { question: '1+1=?', options: ['1', '2'] }, answer: '2', explanation: '略', points: 10, is_active: true }] };
    }
    if (sql.includes('FROM question_attempts') && sql.includes('COUNT(*)')) return { rows: [{ value: 50 }] };
    if (sql.includes('FROM question_attempts')) return { rows: [] };
    if (sql.includes('SELECT * FROM badges')) {
      return { rows: params[0] === 'questions_answered'
        ? [{ id: 1, name: '学习小达人', description: '', icon: 'star', points_reward: 20 }]
        : [] };
    }
    if (sql.includes('INSERT INTO user_badges')) return { rows: [{ id: 21 }], rowCount: 1 };
    if (sql.includes('SELECT points FROM users')) return { rows: [{ points: 100 }] };
    return { rows: [], rowCount: 1 };
  });

  const res = responseRecorder();
  let nextError;
  await questionController.submitAnswer(
    { params: { id: '5' }, user: { id: 7, role: 'child' }, body: { answer: '2' } },
    res,
    (error) => { nextError = error; },
  );

  assert.equal(nextError, undefined);
  assert.equal(res.state.body.data.is_correct, true);
  assert.equal(res.state.body.data.badge_points_earned, 20);
  assert.deepEqual(res.state.body.data.new_badges.map((b) => b.id), [1]);
  assert.equal(res.state.body.data.total_points, 120);
  assert.ok(statements.some(({ sql, params }) => sql.includes('INSERT INTO user_badges') && params[1] === 1));
});

test('每日签到：宠物升级达标解锁 pet_level 徽章', async () => {
  const statements = [];
  pool.connect = async () => fakeClient((sql, params) => {
    statements.push({ sql, params });
    if (sql.includes('SELECT id FROM users')) return { rows: [{ id: 7 }] };
    if (sql.includes('FROM daily_checkins') && sql.includes('SELECT checkin_date')) return { rows: [] };
    if (sql.includes('FROM daily_checkins')) return { rows: [] };
    if (sql.includes('SELECT points FROM users')) return { rows: [{ points: 30 }] };
    if (sql.includes('INSERT INTO pets (child_id)')) return { rows: [], rowCount: 0 };
    if (sql.includes('SELECT id, exp FROM pets')) return { rows: [{ id: 3, exp: 95 }] };
    if (sql.includes('UPDATE pets')) return { rows: [{ exp: 100, level: 2 }], rowCount: 1 };
    if (sql.includes('FROM pets')) return { rows: [{ value: 2 }] };
    if (sql.includes('SELECT * FROM badges')) {
      return { rows: params[0] === 'pet_level'
        ? [{ id: 8, name: '满级狐狸', description: '', icon: 'crown', points_reward: 100 }]
        : [] };
    }
    if (sql.includes('INSERT INTO user_badges')) return { rows: [{ id: 31 }], rowCount: 1 };
    return { rows: [], rowCount: 1 };
  });

  const res = responseRecorder();
  let nextError;
  await checkinController.doCheckin(
    { user: { id: 7, role: 'child' } },
    res,
    (error) => { nextError = error; },
  );

  assert.equal(nextError, undefined);
  assert.equal(res.state.body.data.badge_points_earned, 100);
  assert.deepEqual(res.state.body.data.new_badges.map((b) => b.id), [8]);
  assert.equal(res.state.body.data.total_points, 130);
  assert.equal(res.state.body.data.points_earned, 105);
  assert.match(res.state.body.data.message, /解锁徽章「满级狐狸」/);
});

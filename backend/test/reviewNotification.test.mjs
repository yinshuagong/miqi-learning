/**
 * 审核通知桩测试
 *
 * 本地没有 PostgreSQL，但审核通知的关键风险不在 SQL 语法，而在两件事：
 *   1. 通知是否真的写进了事务（runNotificationHook 里的 SAVEPOINT 必须在事务内，
 *      放到 COMMIT 之后会直接抛错，并把已经成功的审核变成 500）
 *   2. 通知行是否只落在孩子身上（用 notifyChild 会连带给家长插行，
 *      家长点完「通过」立刻收到自己刚做的事）
 *
 * 这里用一个记录型假 client 替换连接池，完整跑 approve/reject 控制器，
 * 断言 SQL 内容、参数、事务状态与执行顺序。
 *
 * 运行：node backend/test/reviewNotification.test.mjs
 */

import assert from 'node:assert/strict';
import { pool } from '../src/config/database.js';

const RECORD_ID = 501;
const CHILD_ID = 2;
const PARENT_ID = 1;
const TASK_TITLE = '整理书包';
const HABIT_NAME = '每天练琴 20 分钟';

/** 构造一个记录所有 SQL 的假连接 */
function makeClient({ failNotification = false, habitBadges = [] } = {}) {
  const log = [];
  let inTx = false;

  const fixtures = [
    {
      // revertReview（习惯）：带 pet_exp_earned 快照，仅已通过记录
      // 必须排在 approveHabit 夹具之前，且匹配串要避开 approveHabit 的 hc.habit_id
      match: /SELECT hc\.id, hc\.child_id, hc\.points_earned, hc\.pet_exp_earned/i,
      rows: [{
        id: RECORD_ID, child_id: CHILD_ID, points_earned: 5, pet_exp_earned: 10,
        status: 'approved', name: HABIT_NAME,
      }],
    },
    {
      // revertReview 的查询：带 points_earned、无 child_name，且只可能是已通过的记录。
      // 必须排在 approve 的夹具之前，否则会被当成 pending 而拒绝撤销
      match: /SELECT tc\.id, tc\.child_id, tc\.points_earned/i,
      rows: [{
        id: RECORD_ID, child_id: CHILD_ID, points_earned: 10,
        status: 'approved', title: TASK_TITLE,
      }],
    },
    {
      // approveTask：按 tc 别名 + 带 title/child_name
      match: /FROM task_completions tc JOIN tasks t/i,
      rows: [{
        id: RECORD_ID, task_id: 9, child_id: CHILD_ID, status: 'pending',
        parent_id: PARENT_ID, points: 10, title: TASK_TITLE, child_name: '米奇',
      }],
    },
    {
      // approveHabit：按 hc 别名
      match: /FROM habit_checkins hc JOIN habits h/i,
      rows: [{
        id: RECORD_ID, habit_id: 7, child_id: CHILD_ID, status: 'pending',
        parent_id: PARENT_ID, points: 5, name: HABIT_NAME, child_name: '米奇',
      }],
    },
    {
      // rejectRecord：表名后是 r 别名，源表别名是 s（SQL 里跨行，必须用 \s+）
      match: /FROM task_completions r\s+JOIN tasks s/i,
      rows: [{
        id: RECORD_ID, child_id: CHILD_ID, status: 'pending', source_id: 9,
        business_date: '2026-12-08', source_name: TASK_TITLE, child_name: '米奇',
      }],
    },
    {
      match: /FROM habit_checkins r\s+JOIN habits s/i,
      rows: [{
        id: RECORD_ID, child_id: CHILD_ID, status: 'pending', source_id: 7,
        business_date: '2026-12-08', source_name: HABIT_NAME, child_name: '米奇',
      }],
    },
    { match: /FROM parent_children WHERE parent_id = \$1 AND child_id/i, rows: [{ id: 1 }] },
    { match: /SELECT points FROM users WHERE id = \$1 AND role/i, rows: [{ points: 100 }] },
    // 徽章按条件类型区分：只有习惯连续打卡类型返回夹具徽章，宠物等级类返回空
    { match: (text, params) => /FROM badges/i.test(text) && params[0] === 'habit_streak', rows: habitBadges },
    // 宠物经验联动：审核通过时读当前经验 90，加 10 后到 100（升级）
    { match: /SELECT id, exp FROM pets WHERE child_id/i, rows: [{ id: 1, exp: 90 }] },
    // unlockHabitBadges 用 ON CONFLICT ... RETURNING id 判断是否为「新解锁」，
    // 返回空行会被当成已拥有，徽章不会计入
    { match: /INSERT INTO user_badges/i, rows: [{ id: 1 }] },
  ];

  const client = {
    released: false,
    async query(sql, params = []) {
      const text = String(sql).trim();
      const isTxStatement = /^(BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE|ROLLBACK TO SAVEPOINT)\b/i.test(text);
      // 真实 PostgreSQL 在事务外执行 SAVEPOINT 会报 25P01，
      // 这里显式复现，防止「把通知挪到 COMMIT 之后」这种改法蒙混过关
      if (/^SAVEPOINT\b/i.test(text) && !inTx) {
        throw new Error('SAVEPOINT can only be used in transaction blocks');
      }

      log.push({ text, params, inTx });

      if (/INSERT INTO notifications/i.test(text)) {
        if (failNotification) throw new Error('模拟通知写入失败');
        return { rows: [], rowCount: 1 };
      }
      if (text === 'BEGIN') {
        inTx = true;
        return { rows: [], rowCount: 0 };
      }
      if (text === 'COMMIT') {
        inTx = false;
        return { rows: [], rowCount: 0 };
      }
      if (text === 'ROLLBACK') {
        inTx = false;
        return { rows: [], rowCount: 0 };
      }
      if (isTxStatement) return { rows: [], rowCount: 0 };

      for (const f of fixtures) {
        const hit = typeof f.match === 'function' ? f.match(text, params) : f.match.test(text);
        if (hit) return { rows: f.rows, rowCount: f.rows.length };
      }
      return { rows: [], rowCount: 0 };
    },
    release() {
      this.released = true;
    },
  };

  return { client, log };
}

/** 跑一次控制器，返回 { payload, errors, log } */
async function run(kind, action, opts = {}) {
  const { client, log } = makeClient(opts);
  const originalConnect = pool.connect;
  const originalQuery = pool.query;
  pool.connect = async () => client;
  pool.query = async (sql, params) => client.query(sql, params);

  const payloads = [];
  const errors = [];
  const req = {
    params: { kind, id: String(RECORD_ID) },
    user: { id: PARENT_ID, nickname: '妈妈', username: 'mom' },
  };
  const res = {
    json: (payload) => payloads.push(payload),
    status() { return this; },
  };
  const next = (err) => errors.push(err);

  const { approveReview, rejectReview, revertReview } = await import('../src/controllers/reviewController.js');
  const handlers = { approve: approveReview, reject: rejectReview, revert: revertReview };
  const handler = handlers[action];

  const originalError = console.error;
  const swallowed = [];
  console.error = (...args) => swallowed.push(args.join(' '));
  try {
    await handler(req, res, next);
  } finally {
    console.error = originalError;
    pool.connect = originalConnect;
    pool.query = originalQuery;
  }

  return { payload: payloads[0], errors, log, swallowed, released: client.released };
}

const results = [];
const check = (name, fn) => {
  try {
    fn();
    results.push(`PASS ${name}`);
  } catch (err) {
    results.push(`FAIL ${name}\n     ${err.message}`);
  }
};

/** 从记录中取出通知插入与 COMMIT 的位置信息 */
function inspectNotification(log) {
  const notif = log.filter((q) => /INSERT INTO notifications/i.test(q.text));
  const notifIndex = log.findIndex((q) => /INSERT INTO notifications/i.test(q.text));
  const commitIndex = log.findIndex((q) => q.text === 'COMMIT');
  return { notif, notifIndex, commitIndex };
}

// ---------- 1. 任务：审核通过 ----------
{
  const r = await run('task', 'approve');
  check('任务审核通过：HTTP 返回 approved', () => {
    assert.equal(r.errors.length, 0, `未预期异常：${r.errors[0]?.message}`);
    assert.equal(r.payload?.data?.status, 'approved');
    assert.equal(r.payload?.data?.points_earned, 10);
  });
  const { notif, notifIndex, commitIndex } = inspectNotification(r.log);
  check('任务审核通过：恰好一条通知', () => assert.equal(notif.length, 1));
  check('任务审核通过：通知只落给孩子（parent_id 为 NULL、无 UNIONSELECT）', () => {
    assert.match(notif[0].text, /VALUES\s*\(NULL::int/i);
    assert.doesNotMatch(notif[0].text, /parent_children/i);
  });
  check('任务审核通过：接收人是孩子、类型 review、关联记录正确', () => {
    assert.equal(notif[0].params[0], CHILD_ID);
    assert.equal(notif[0].params[1], 'review');
    assert.equal(notif[0].params[3], RECORD_ID);
  });
  check('任务审核通过：通知内容含任务名与积分数', () => {
    assert.ok(notif[0].params[2].includes(TASK_TITLE), notif[0].params[2]);
    assert.ok(notif[0].params[2].includes('+10'), notif[0].params[2]);
    assert.ok(notif[0].params[2].includes('通过'), notif[0].params[2]);
  });
  check('任务审核通过：通知写在事务内且在 COMMIT 之前', () => {
    assert.equal(notif[0].inTx, true, '通知在事务外执行');
    assert.ok(notifIndex < commitIndex, `通知 ${notifIndex} 在 COMMIT ${commitIndex} 之后`);
  });
  check('任务审核通过：连接已归还', () => assert.equal(r.released, true));
}

// ---------- 2. 习惯：审核通过且解锁徽章 ----------
{
  const r = await run('habit', 'approve', {
    habitBadges: [{ id: 3, name: '坚持之星', points_reward: 20 }],
  });
  const { notif } = inspectNotification(r.log);
  check('习惯审核通过：返回 approved 且积分含徽章奖励', () => {
    assert.equal(r.errors.length, 0, `未预期异常：${r.errors[0]?.message}`);
    assert.equal(r.payload?.data?.status, 'approved');
    assert.equal(r.payload?.data?.points_earned, 5);
    assert.equal(r.payload?.data?.badge_points_earned, 20);
  });
  check('习惯审核通过：通知含习惯名、总积分与徽章名', () => {
    assert.equal(notif.length, 1);
    const content = notif[0].params[2];
    assert.ok(content.includes(HABIT_NAME), content);
    assert.ok(content.includes('+25'), content);
    assert.ok(content.includes('坚持之星'), content);
  });
  check('习惯审核通过：宠物经验 +10 并回传', () => {
    assert.equal(r.payload?.data?.pet_exp_gained, 10);
  });
  check('习惯审核通过：通知里提示小狐狸加经验', () => {
    assert.ok(notif[0].params[2].includes('小狐狸 +10 经验'), notif[0].params[2]);
  });
  check('习惯审核通过：经验写入与积分同一事务（COMMIT 之前）', () => {
    const petIndex = r.log.findIndex((q) => /UPDATE pets/i.test(q.text));
    const commitIndex = r.log.findIndex((q) => q.text === 'COMMIT');
    assert.ok(petIndex > -1, '没有更新宠物经验');
    assert.ok(petIndex < commitIndex, `宠物经验 ${petIndex} 在 COMMIT ${commitIndex} 之后`);
  });
}

// ---------- 3. 任务：拒绝 ----------
{
  const r = await run('task', 'reject');
  const { notif, notifIndex, commitIndex } = inspectNotification(r.log);
  check('任务拒绝：HTTP 返回 rejected', () => {
    assert.equal(r.errors.length, 0, `未预期异常：${r.errors[0]?.message}`);
    assert.equal(r.payload?.data?.status, 'rejected');
  });
  check('任务拒绝：通知落给孩子且含任务名', () => {
    assert.equal(notif.length, 1);
    assert.equal(notif[0].params[0], CHILD_ID);
    assert.ok(notif[0].params[2].includes(TASK_TITLE), notif[0].params[2]);
    assert.match(notif[0].text, /VALUES\s*\(NULL::int/i);
  });
  check('任务拒绝：通知在事务内且在 COMMIT 之前', () => {
    assert.equal(notif[0].inTx, true);
    assert.ok(notifIndex < commitIndex);
  });
}

// ---------- 4. 通知写入失败不能影响审核 ----------
{
  const r = await run('task', 'approve', { failNotification: true });
  check('通知写入失败：审核仍然成功', () => {
    assert.equal(r.errors.length, 0, `审核被通知失败拖垮：${r.errors[0]?.message}`);
    assert.equal(r.payload?.data?.status, 'approved');
  });
  check('通知写入失败：SAVEPOINT 被回滚而不是整体 ROLLBACK', () => {
    const rolledBackToSavepoint = r.log.some((q) => /ROLLBACK TO SAVEPOINT/i.test(q.text));
    const fullRollback = r.log.some((q) => q.text === 'ROLLBACK');
    assert.ok(rolledBackToSavepoint, '没有回滚到 SAVEPOINT');
    assert.equal(fullRollback, false, '发生了整体 ROLLBACK');
  });
  check('通知写入失败：失败被记录到日志', () => {
    assert.ok(r.swallowed.some((line) => line.includes('通知写入失败')), r.swallowed.join(' | '));
  });
}

// ---------- 5. 家长撤销审核：只通知孩子，家长不该收到自己的动作 ----------
{
  const r = await run('task', 'revert');
  const { notif, notifIndex, commitIndex } = inspectNotification(r.log);
  check('撤销审核：接口成功且回到待审核', () => {
    assert.equal(r.errors.length, 0, `未预期异常：${r.errors[0]?.message}`);
    assert.equal(r.payload?.data?.status, 'pending');
  });
  check('撤销审核：通知只落孩子，不给自己加角标', () => {
    assert.equal(notif.length, 1);
    assert.equal(notif[0].params[0], CHILD_ID);
    assert.match(notif[0].text, /VALUES\s*\(NULL::int/i);
    assert.doesNotMatch(notif[0].text, /parent_children/i);
  });
  check('撤销审核：通知内容含任务名与扣回说明', () => {
    assert.ok(notif[0].params[2].includes('撤销'), notif[0].params[2]);
    assert.ok(notif[0].params[2].includes(TASK_TITLE), notif[0].params[2]);
    assert.ok(notif[0].params[2].includes('扣回'), notif[0].params[2]);
  });
  check('撤销审核：通知在事务内且在 COMMIT 之前', () => {
    assert.equal(notif[0].inTx, true);
    assert.ok(notifIndex < commitIndex);
  });
}

// ---------- 5B. 撤销习惯打卡：按快照扣回宠物经验 ----------
{
  const r = await run('habit', 'revert');
  check('撤销习惯打卡：回到待审核并按快照扣回宠物经验', () => {
    assert.equal(r.errors.length, 0, `未预期异常：${r.errors[0]?.message}`);
    assert.equal(r.payload?.data?.status, 'pending');
    assert.equal(r.payload?.data?.points_reverted, 5);
    assert.equal(r.payload?.data?.pet_exp_reverted, 10);
  });
}

// ---------- 6. 超长文案被截断 ----------
{
  const { notifyChildOnly } = await import('../src/services/notificationService.js');
  const { client, log } = makeClient();
  const longName = '超长任务名'.repeat(80); // 400 字
  await notifyChildOnly(CHILD_ID, 'review', `家长通过了你的「${longName}」任务`, RECORD_ID, client);
  const insert = log.find((q) => /INSERT INTO notifications/i.test(q.text));
  check('超长文案：截断到 290 字以内且不切断代理对', () => {
    const chars = Array.from(insert.params[2]);
    assert.ok(chars.length <= 290, `长度 ${chars.length}`);
    assert.ok(!/\uFFFD/.test(insert.params[2]), '出现替换字符');
  });
}

console.log(results.join('\n'));
const failed = results.filter((line) => line.startsWith('FAIL')).length;
console.log(`\n${results.length - failed}/${results.length} 通过`);
process.exit(failed === 0 ? 0 : 1);

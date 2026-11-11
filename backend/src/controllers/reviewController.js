// 审核控制器
// 家长审核孩子提交的任务完成 / 习惯打卡记录
// 审核通过 → 发放积分 + status=approved；拒绝 → status=rejected；撤销 → 扣回积分 + 回到待审核

import { pool } from '../config/database.js';
import { awardPoints } from '../services/pointService.js';
import { logAudit } from '../services/auditService.js';
import { notifyChild } from '../services/notificationService.js';
import { NotFoundError, ForbiddenError, ValidationError } from '../middleware/errorHandler.js';

/**
 * GET /api/reviews — 家长查看待审核记录
 * query: ?type=task|habit|all&status=pending|approved|rejected
 */
export const listReviews = async (req, res, next) => {
  try {
    const parentId = req.user.id;
    const { type = 'all', status = 'pending' } = req.query;

    const statusFilter = status && status !== 'all' ? ' AND r.status = $2' : '';
    const taskStatusFilter = status && status !== 'all' ? ' AND tc.status = $2' : '';
    const habitStatusFilter = status && status !== 'all' ? ' AND hc.status = $2' : '';
    const params = [parentId];
    if (statusFilter) params.push(status);

    const tasks = [];
    const habits = [];

    // 任务完成记录（按「我绑定的孩子」过滤，而非按任务创建者）
    // 多家长共管同一孩子时，孩子提交的记录属于孩子本人，任何绑定家长都应能审核
    if (type === 'all' || type === 'task') {
      const t = await pool.query(
        `SELECT tc.id, tc.child_id, tc.completed_date, tc.points_earned, tc.status,
                tc.created_at, tc.reviewed_at,
                t.title AS name, t.points, u.nickname AS child_name,
                COALESCE(rv.nickname, rv.username) AS reviewer_name
         FROM task_completions tc
         JOIN tasks t ON t.id = tc.task_id
         JOIN users u ON u.id = tc.child_id
         LEFT JOIN users rv ON rv.id = tc.reviewer_id
         WHERE tc.child_id IN (SELECT child_id FROM parent_children WHERE parent_id = $1)${taskStatusFilter}
         ORDER BY tc.created_at DESC
         LIMIT 100`,
        params
      );
      for (const r of t.rows) tasks.push({ ...r, kind: 'task' });
    }

    // 习惯打卡记录
    if (type === 'all' || type === 'habit') {
      const h = await pool.query(
        `SELECT hc.id, hc.child_id, hc.checkin_date, hc.status,
                hc.created_at, hc.reviewed_at,
                h.name, h.points, u.nickname AS child_name,
                COALESCE(rv.nickname, rv.username) AS reviewer_name
         FROM habit_checkins hc
         JOIN habits h ON h.id = hc.habit_id
         JOIN users u ON u.id = hc.child_id
         LEFT JOIN users rv ON rv.id = hc.reviewer_id
         WHERE hc.child_id IN (SELECT child_id FROM parent_children WHERE parent_id = $1)${habitStatusFilter}
         ORDER BY hc.created_at DESC
         LIMIT 100`,
        params
      );
      for (const r of h.rows) habits.push({ ...r, kind: 'habit' });
    }

    // 合并按时间排序
    const all = [...tasks, ...habits].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    res.json({ success: true, data: { reviews: all, total: all.length, pending: all.filter((r) => r.status === 'pending').length } });
  } catch (err) {
    next(err);
  }
};

/**
 * 审核通过（任务或习惯）
 * 校验归属 → status=approved → 发放积分（事务）
 */
const approveTask = async (client, recordId, reviewerId) => {
  const rec = await client.query(
    `SELECT tc.id, tc.task_id, tc.child_id, tc.status, t.parent_id, t.points, t.title
     FROM task_completions tc JOIN tasks t ON t.id = tc.task_id
     WHERE tc.id = $1 FOR UPDATE`,
    [recordId]
  );
  if (rec.rows.length === 0) throw new NotFoundError('完成记录不存在');
  const r = rec.rows[0];
  if (r.status !== 'pending') throw new ValidationError('该记录已审核过');
  await client.query(
    `UPDATE task_completions
     SET status = 'approved', reviewer_id = $2, reviewed_at = NOW(), updated_at = NOW()
     WHERE id = $1`,
    [recordId, reviewerId]
  );
  const total = await awardPoints(r.child_id, r.points, `任务完成审核通过: ${r.title}`, client, 'task');
  return { points: r.points, total };
};

const approveHabit = async (client, recordId, reviewerId) => {
  const rec = await client.query(
    `SELECT hc.id, hc.habit_id, hc.child_id, hc.status, h.parent_id, h.points, h.name
     FROM habit_checkins hc JOIN habits h ON h.id = hc.habit_id
     WHERE hc.id = $1 FOR UPDATE`,
    [recordId]
  );
  if (rec.rows.length === 0) throw new NotFoundError('打卡记录不存在');
  const r = rec.rows[0];
  if (r.status !== 'pending') throw new ValidationError('该记录已审核过');
  await client.query(
    `UPDATE habit_checkins
     SET status = 'approved', reviewer_id = $2, reviewed_at = NOW(), updated_at = NOW()
     WHERE id = $1`,
    [recordId, reviewerId]
  );
  const total = await awardPoints(r.child_id, r.points, `习惯打卡审核通过: ${r.name}`, client, 'habit');
  return { points: r.points, total };
};

const rejectRecord = async (client, table, recordId, reviewerId) => {
  const rec = await client.query(
    `SELECT id, status FROM ${table} WHERE id = $1 FOR UPDATE`,
    [recordId]
  );
  if (rec.rows.length === 0) throw new NotFoundError('记录不存在');
  if (rec.rows[0].status !== 'pending') throw new ValidationError('该记录已审核过');
  await client.query(
    `UPDATE ${table}
     SET status = 'rejected', reviewer_id = $2, reviewed_at = NOW(), updated_at = NOW()
     WHERE id = $1`,
    [recordId, reviewerId]
  );
};

/**
 * POST /api/reviews/:kind/:id/approve — 审核通过
 * kind: task | habit
 */
export const approveReview = async (req, res, next) => {
  const client = await pool.connect();
  try {
    const { kind } = req.params;
    const recordId = parseInt(req.params.id, 10);
    if (Number.isNaN(recordId)) throw new ValidationError('记录 ID 必须为数字');

    await client.query('BEGIN');
    let result;
    const reviewerId = req.user.id;
    if (kind === 'task') {
      result = await approveTask(client, recordId, reviewerId);
    } else if (kind === 'habit') {
      result = await approveHabit(client, recordId, reviewerId);
    } else {
      throw new ValidationError('kind 必须是 task 或 habit');
    }
    await client.query('COMMIT');
    // 操作日志：记录是哪个家长审核的
    const actor = req.user;
    await logAudit(actor.id, actor.nickname || actor.username, 'approve', `review_${kind}`, recordId,
      `审核通过 ${kind === 'task' ? '任务' : '习惯'}记录 #${recordId}，+${result.points}积分`);
    res.json({ success: true, data: { id: recordId, status: 'approved', points_earned: result.points, total_points: result.total } });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
};

/**
 * POST /api/reviews/:kind/:id/reject — 拒绝
 */
export const rejectReview = async (req, res, next) => {
  const client = await pool.connect();
  try {
    const { kind } = req.params;
    const recordId = parseInt(req.params.id, 10);
    if (Number.isNaN(recordId)) throw new ValidationError('记录 ID 必须为数字');
    if (kind !== 'task' && kind !== 'habit') throw new ValidationError('kind 必须是 task 或 habit');

    await client.query('BEGIN');
    await rejectRecord(client, kind === 'task' ? 'task_completions' : 'habit_checkins', recordId, req.user.id);
    await client.query('COMMIT');
    // 操作日志
    const actor = req.user;
    await logAudit(actor.id, actor.nickname || actor.username, 'reject', `review_${kind}`, recordId,
      `拒绝 ${kind === 'task' ? '任务' : '习惯'}记录 #${recordId}`);
    res.json({ success: true, data: { id: recordId, status: 'rejected' } });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
};

/**
 * POST /api/reviews/:kind/:id/revert — 撤销审核（仅家长）
 * 已通过 → 回到待审核 + 扣回当时发放的积分 + 通知孩子
 */
export const revertReview = async (req, res, next) => {
  const client = await pool.connect();
  try {
    const { kind } = req.params;
    const recordId = parseInt(req.params.id, 10);
    if (Number.isNaN(recordId)) throw new ValidationError('记录 ID 必须为数字');
    if (kind !== 'task' && kind !== 'habit') throw new ValidationError('kind 必须是 task 或 habit');

    await client.query('BEGIN');

    // 查记录（approved 才能撤销）
    let rec;
    if (kind === 'task') {
      rec = await client.query(
        `SELECT tc.id, tc.child_id, tc.points_earned, tc.status, t.title
         FROM task_completions tc JOIN tasks t ON t.id = tc.task_id
         WHERE tc.id = $1 FOR UPDATE`,
        [recordId]
      );
    } else {
      rec = await client.query(
        `SELECT hc.id, hc.child_id, hc.points_earned, hc.status, h.name
         FROM habit_checkins hc JOIN habits h ON h.id = hc.habit_id
         WHERE hc.id = $1 FOR UPDATE`,
        [recordId]
      );
    }
    if (rec.rows.length === 0) throw new NotFoundError('记录不存在');
    const r = rec.rows[0];
    if (r.status !== 'approved') throw new ValidationError('只有已通过的记录可以撤销');

    // 状态回到待审核，同时清空审核人记录（撤销后由下一位审核的家长重新记录）
    const table = kind === 'task' ? 'task_completions' : 'habit_checkins';
    await client.query(
      `UPDATE ${table}
       SET status = 'pending', reviewer_id = NULL, reviewed_at = NULL, updated_at = NOW()
       WHERE id = $1`,
      [recordId]
    );

    // 扣回当时发放的积分（负值流水，直接更新用户积分 + 写流水）
    const points = r.points_earned || 0;
    let total = null;
    if (points > 0) {
      const name = kind === 'task' ? r.title : r.name;
      const balanceRes = await client.query(
        'SELECT points FROM users WHERE id = $1 FOR UPDATE',
        [r.child_id]
      );
      const current = balanceRes.rows[0]?.points ?? 0;
      const newBalance = Math.max(0, current - points);
      await client.query(
        'UPDATE users SET points = $1, updated_at = NOW() WHERE id = $2',
        [newBalance, r.child_id]
      );
      await client.query(
        `INSERT INTO point_ledger (child_id, change_amount, balance_after, source_type, description)
         VALUES ($1, $2, $3, 'revert', $4)`,
        [r.child_id, -points, newBalance, `审核撤销扣回: ${name}`]
      );
      total = newBalance;
    }

    // 通知孩子（撤销后儿童端收到通知）
    try {
      const kindName = kind === 'task' ? '任务' : '习惯';
      const name = kind === 'task' ? r.title : r.name;
      await notifyChild(r.child_id, 'review', `家长撤销了「${name}」${kindName}的审核，积分已扣回`, recordId, client);
    } catch (notifErr) {
      console.error('[notify] 撤销通知失败:', notifErr.message);
    }

    await client.query('COMMIT');

    // 操作日志
    const actor = req.user;
    await logAudit(actor.id, actor.nickname || actor.username, 'revert', `review_${kind}`, recordId,
      `撤销 ${kind === 'task' ? '任务' : '习惯'}记录 #${recordId} 的审核，扣回 ${points} 积分`);

    res.json({ success: true, data: { id: recordId, status: 'pending', points_reverted: points, total_points: total } });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
};

export default { listReviews, approveReview, rejectReview, revertReview };



// 审核控制器
// 家长审核孩子提交的任务完成 / 习惯打卡记录
// 审核通过 → 发放积分 + status=approved；拒绝 → status=rejected

import { pool } from '../config/database.js';
import { awardPoints } from '../services/pointService.js';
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

    // 任务完成记录（归属校验：任务必须属于该家长）
    if (type === 'all' || type === 'task') {
      const t = await pool.query(
        `SELECT tc.id, tc.child_id, tc.completed_date, tc.points_earned, tc.status, tc.created_at,
                t.title AS name, t.points, u.nickname AS child_name
         FROM task_completions tc
         JOIN tasks t ON t.id = tc.task_id
         JOIN users u ON u.id = tc.child_id
         WHERE t.parent_id = $1${taskStatusFilter}
         ORDER BY tc.created_at DESC
         LIMIT 100`,
        params
      );
      for (const r of t.rows) tasks.push({ ...r, kind: 'task' });
    }

    // 习惯打卡记录
    if (type === 'all' || type === 'habit') {
      const h = await pool.query(
        `SELECT hc.id, hc.child_id, hc.checkin_date, hc.status, hc.created_at,
                h.name, h.points, u.nickname AS child_name
         FROM habit_checkins hc
         JOIN habits h ON h.id = hc.habit_id
         JOIN users u ON u.id = hc.child_id
         WHERE h.parent_id = $1${habitStatusFilter}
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
const approveTask = async (client, recordId) => {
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
    `UPDATE task_completions SET status = 'approved', updated_at = NOW() WHERE id = $1`,
    [recordId]
  );
  const total = await awardPoints(r.child_id, r.points, `任务完成审核通过: ${r.title}`, client, 'task');
  return { points: r.points, total };
};

const approveHabit = async (client, recordId) => {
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
    `UPDATE habit_checkins SET status = 'approved', updated_at = NOW() WHERE id = $1`,
    [recordId]
  );
  const total = await awardPoints(r.child_id, r.points, `习惯打卡审核通过: ${r.name}`, client, 'habit');
  return { points: r.points, total };
};

const rejectRecord = async (client, table, recordId) => {
  const rec = await client.query(
    `SELECT id, status FROM ${table} WHERE id = $1 FOR UPDATE`,
    [recordId]
  );
  if (rec.rows.length === 0) throw new NotFoundError('记录不存在');
  if (rec.rows[0].status !== 'pending') throw new ValidationError('该记录已审核过');
  await client.query(
    `UPDATE ${table} SET status = 'rejected', updated_at = NOW() WHERE id = $1`,
    [recordId]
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
    if (kind === 'task') {
      result = await approveTask(client, recordId);
    } else if (kind === 'habit') {
      result = await approveHabit(client, recordId);
    } else {
      throw new ValidationError('kind 必须是 task 或 habit');
    }
    await client.query('COMMIT');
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
    await rejectRecord(client, kind === 'task' ? 'task_completions' : 'habit_checkins', recordId);
    await client.query('COMMIT');
    res.json({ success: true, data: { id: recordId, status: 'rejected' } });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
};

export default { listReviews, approveReview, rejectReview };



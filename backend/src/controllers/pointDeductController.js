// 积分扣除控制器：家长直接扣除孩子积分（无需审批，可撤销）
import { pool } from '../config/database.js';
import { deductPoints, getPoints } from '../services/pointService.js';
import { notifyChild } from '../services/notificationService.js';
import { logAudit } from '../services/auditService.js';
import { ValidationError, NotFoundError } from '../middleware/errorHandler.js';

/**
 * POST /api/points/deduct 家长直接扣除孩子积分
 * body: { child_id, points, reason }
 */
export const deductPointsByParent = async (req, res, next) => {
  const client = await pool.connect();
  try {
    const { child_id: childId, points, reason } = req.body;
    const p = parseInt(points, 10);
    if (!childId || Number.isNaN(p) || p <= 0 || p > 10000) {
      throw new ValidationError('积分必须为 1-10000 的整数');
    }
    const rsn = String(reason || '家长扣除积分').slice(0, 200);

    await client.query('BEGIN');

    // 校验孩子绑定关系
    const bind = await client.query(
      'SELECT 1 FROM parent_children WHERE parent_id = $1 AND child_id = $2',
      [req.user.id, childId]
    );
    if (bind.rows.length === 0) {
      throw new NotFoundError('该孩子未绑定在当前家长名下');
    }

    // 校验积分充足并扣除
    const current = await getPoints(childId);
    if (current < p) {
      throw new ValidationError(`孩子积分不足，当前 ${current}，无法扣除 ${p}`);
    }
    await deductPoints(childId, p, client, rsn, 'deduct');

    // 写扣除记录（供撤销）
    const ins = await client.query(
      `INSERT INTO point_deductions (parent_id, child_id, points, reason)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [req.user.id, childId, p, rsn]
    );

    // 通知孩子
    try {
      await notifyChild(childId, 'deduct', `家长扣除了 ${p} 积分（${rsn}）`, ins.rows[0].id, client);
    } catch (notifErr) {
      console.error('[notify] 扣除通知失败:', notifErr.message);
    }

    await client.query('COMMIT');

    await logAudit(req.user.id, req.user.nickname || req.user.username, 'deduct', 'points', ins.rows[0].id,
      `扣除孩子积分 ${p} 分（${rsn}）`);

    res.json({ success: true, data: { id: ins.rows[0].id, points: p, current: current - p } });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
};

/**
 * POST /api/points/deduct/:id/revert 撤销扣除（退回积分）
 */
export const revertDeduction = async (req, res, next) => {
  const client = await pool.connect();
  try {
    const id = parseInt(req.params.id, 10);
    if (Number.isNaN(id)) throw new ValidationError('记录 ID 必须为数字');

    await client.query('BEGIN');
    const rec = await client.query(
      `SELECT * FROM point_deductions WHERE id = $1 AND parent_id = $2 FOR UPDATE`,
      [id, req.user.id]
    );
    if (rec.rows.length === 0) throw new NotFoundError('扣除记录不存在或无权操作');
    const d = rec.rows[0];
    if (d.status !== 'active') throw new ValidationError('该扣除已撤销过');

    // 退回积分（正数入账）
    const current = await getPoints(d.child_id);
    const newBalance = current + d.points;
    await client.query(
      'UPDATE users SET points = $1, updated_at = NOW() WHERE id = $2',
      [newBalance, d.child_id]
    );
    await client.query(
      `INSERT INTO point_ledger (child_id, change_amount, balance_after, source_type, description)
       VALUES ($1, $2, $3, 'revert', $4)`,
      [d.child_id, d.points, newBalance, `撤销扣除退回: ${d.reason || '积分扣除'}`]
    );
    await client.query(
      `UPDATE point_deductions SET status = 'reverted', reverted_at = NOW() WHERE id = $1`,
      [id]
    );

    // 通知孩子
    try {
      await notifyChild(d.child_id, 'deduct', `家长撤销了积分扣除，退回 ${d.points} 积分（${d.reason || ''}）`, id, client);
    } catch (notifErr) {
      console.error('[notify] 撤销扣除通知失败:', notifErr.message);
    }

    await client.query('COMMIT');

    await logAudit(req.user.id, req.user.nickname || req.user.username, 'revert', 'points', id,
      `撤销积分扣除 ${d.points} 分（${d.reason || ''}）`);

    res.json({ success: true, data: { id, points: d.points, current: newBalance } });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
};

/**
 * GET /api/points/deduct-records 扣除记录
 * 家长：自己名下所有孩子的扣除记录；儿童：自己的记录
 */
export const listDeductions = async (req, res, next) => {
  try {
    const { role, id: userId } = req.user;
    const limit = Math.min(parseInt(req.query.limit, 10) || 50, 200);
    let result;
    if (role === 'parent') {
      result = await pool.query(
        `SELECT d.id, d.child_id, d.points, d.reason, d.status, d.created_at, d.reverted_at,
                u.nickname AS child_nickname
         FROM point_deductions d
         JOIN users u ON u.id = d.child_id
         WHERE d.parent_id = $1
         ORDER BY d.created_at DESC, d.id DESC
         LIMIT $2`,
        [userId, limit]
      );
    } else {
      result = await pool.query(
        `SELECT d.id, d.points, d.reason, d.status, d.created_at, d.reverted_at
         FROM point_deductions d
         WHERE d.child_id = $1
         ORDER BY d.created_at DESC, d.id DESC
         LIMIT $2`,
        [userId, limit]
      );
    }
    res.json({ success: true, data: { records: result.rows } });
  } catch (err) {
    next(err);
  }
};

export default { deductPointsByParent, revertDeduction, listDeductions };

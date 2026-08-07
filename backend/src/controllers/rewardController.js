// 奖励控制器 rewardController.js
// 「米奇学习大闯关」家长自定义积分兑换奖励
// 家长创建/编辑/删除奖励，儿童用积分兑换，家长标记兑现

import { pool } from '../config/database.js';
import { deductPoints, getPoints } from '../services/pointService.js';
import {
  NotFoundError,
  ForbiddenError,
  ValidationError,
} from '../middleware/errorHandler.js';

/**
 * 获取奖励列表
 * - 家长：自己创建的活跃奖励
 * - 儿童：其家长创建的活跃奖励
 */
export const getRewards = async (req, res, next) => {
  try {
    const { role, id: userId } = req.user;
    let rows;
    if (role === 'parent') {
      const result = await pool.query(
        `SELECT * FROM reward_items WHERE parent_id = $1 AND is_active = true ORDER BY points ASC, created_at DESC`,
        [userId]
      );
      rows = result.rows;
    } else {
      const result = await pool.query(
        `SELECT r.* FROM reward_items r
         INNER JOIN parent_children pc ON pc.parent_id = r.parent_id
         WHERE pc.child_id = $1 AND r.is_active = true
         ORDER BY r.points ASC, r.created_at DESC`,
        [userId]
      );
      rows = result.rows;
    }
    res.json({ success: true, data: rows });
  } catch (err) {
    next(err);
  }
};

/**
 * 家长创建奖励
 * body: { title, points, description?, icon? }
 */
export const createReward = async (req, res, next) => {
  try {
    const { title, points, description = '', icon = '🎁' } = req.body;
    const result = await pool.query(
      `INSERT INTO reward_items (parent_id, title, description, points, icon)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [req.user.id, title, description, points, icon]
    );
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (err) {
    next(err);
  }
};

/**
 * 家长编辑奖励
 */
export const updateReward = async (req, res, next) => {
  try {
    const rewardId = parseInt(req.params.id, 10);
    const { title, points, description, icon, is_active } = req.body;

    // 校验归属
    const exists = await pool.query(
      'SELECT id FROM reward_items WHERE id = $1 AND parent_id = $2',
      [rewardId, req.user.id]
    );
    if (exists.rows.length === 0) {
      throw new NotFoundError('奖励不存在或无权修改');
    }

    const result = await pool.query(
      `UPDATE reward_items
       SET title = COALESCE($1, title),
           points = COALESCE($2, points),
           description = COALESCE($3, description),
           icon = COALESCE($4, icon),
           is_active = COALESCE($5, is_active),
           updated_at = NOW()
       WHERE id = $6 RETURNING *`,
      [title ?? null, points ?? null, description ?? null, icon ?? null, is_active ?? null, rewardId]
    );
    res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    next(err);
  }
};

/**
 * 家长删除奖励（软删）
 */
export const deleteReward = async (req, res, next) => {
  try {
    const rewardId = parseInt(req.params.id, 10);
    const result = await pool.query(
      `UPDATE reward_items SET is_active = false, updated_at = NOW()
       WHERE id = $1 AND parent_id = $2 RETURNING id`,
      [rewardId, req.user.id]
    );
    if (result.rows.length === 0) {
      throw new NotFoundError('奖励不存在或无权删除');
    }
    res.json({ success: true, data: { id: rewardId, deleted: true } });
  } catch (err) {
    next(err);
  }
};

/**
 * 儿童兑换奖励
 * 事务：校验奖励 → 扣积分 → 写兑换记录
 */
export const redeemReward = async (req, res, next) => {
  const client = await pool.connect();
  try {
    const childId = req.user.id;
    const rewardId = parseInt(req.params.id, 10);

    // 1. 校验奖励存在且属于该儿童的家长
    const rewardRes = await client.query(
      `SELECT r.* FROM reward_items r
       INNER JOIN parent_children pc ON pc.parent_id = r.parent_id
       WHERE r.id = $1 AND pc.child_id = $2 AND r.is_active = true
       FOR UPDATE OF r`,
      [rewardId, childId]
    );
    if (rewardRes.rows.length === 0) {
      throw new NotFoundError('奖励不存在或不可兑换');
    }
    const reward = rewardRes.rows[0];

    // 2. 校验积分足够并扣减（复用外部事务客户端）
    const currentPoints = await getPoints(childId);
    if (currentPoints < reward.points) {
      throw new ValidationError(`积分不足，需要 ${reward.points} 积分，当前 ${currentPoints}`, 'INSUFFICIENT_POINTS');
    }
    await deductPoints(childId, reward.points, client, `兑换奖励: ${reward.title}`, 'reward');

    // 3. 写兑换记录
    const insertRes = await client.query(
      `INSERT INTO reward_redemptions (child_id, reward_id, points_spent)
       VALUES ($1, $2, $3) RETURNING *`,
      [childId, rewardId, reward.points]
    );

    await client.query('COMMIT');
    res.status(201).json({
      success: true,
      data: {
        redemption: insertRes.rows[0],
        remaining_points: currentPoints - reward.points,
        reward: { title: reward.title, icon: reward.icon },
      },
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
};

/**
 * 获取兑换记录
 * - 家长：所有孩子的兑换记录（含孩子昵称）
 * - 儿童：自己的兑换记录
 */
export const getRedemptions = async (req, res, next) => {
  try {
    const { role, id: userId } = req.user;
    let result;
    if (role === 'parent') {
      result = await pool.query(
        `SELECT rr.*, ri.title AS reward_title, ri.icon AS reward_icon, u.nickname AS child_nickname
         FROM reward_redemptions rr
         INNER JOIN reward_items ri ON ri.id = rr.reward_id
         INNER JOIN users u ON u.id = rr.child_id
         WHERE ri.parent_id = $1
         ORDER BY rr.redeemed_at DESC`,
        [userId]
      );
    } else {
      result = await pool.query(
        `SELECT rr.*, ri.title AS reward_title, ri.icon AS reward_icon
         FROM reward_redemptions rr
         INNER JOIN reward_items ri ON ri.id = rr.reward_id
         WHERE rr.child_id = $1
         ORDER BY rr.redeemed_at DESC`,
        [userId]
      );
    }
    res.json({ success: true, data: result.rows });
  } catch (err) {
    next(err);
  }
};

/**
 * 家长标记兑换完成/取消
 * body: { status: 'done' | 'cancelled' }
 */
export const completeRedemption = async (req, res, next) => {
  try {
    const redemptionId = parseInt(req.params.id, 10);
    const { status } = req.body;
    if (!['done', 'cancelled'].includes(status)) {
      throw new ValidationError('status 必须为 done 或 cancelled', 'INVALID_STATUS');
    }

    // 校验该兑换记录属于当前家长创建的奖励
    const exists = await pool.query(
      `SELECT rr.id FROM reward_redemptions rr
       INNER JOIN reward_items ri ON ri.id = rr.reward_id
       WHERE rr.id = $1 AND ri.parent_id = $2`,
      [redemptionId, req.user.id]
    );
    if (exists.rows.length === 0) {
      throw new NotFoundError('兑换记录不存在或无权操作');
    }

    const result = await pool.query(
      `UPDATE reward_redemptions SET status = $1, completed_at = NOW()
       WHERE id = $2 RETURNING *`,
      [status, redemptionId]
    );
    res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    next(err);
  }
};

export default {
  getRewards,
  createReward,
  updateReward,
  deleteReward,
  redeemReward,
  getRedemptions,
  completeRedemption,
};

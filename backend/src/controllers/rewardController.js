// 奖励控制器 rewardController.js
// 「米奇学习大闯关」家长自定义积分兑换奖励
// 家长创建/编辑/删除奖励，儿童用积分兑换，家长标记兑现

import { pool } from '../config/database.js';
import { deductPoints, getPoints } from '../services/pointService.js';
import { notifyParents, notifyChild } from '../services/notificationService.js';
import { logAudit } from '../services/auditService.js';
import { familyParentIdsSubquery } from '../utils/familyAccess.js';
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
      // 显示「我绑定孩子所属家庭」创建的奖励，避免多家长共管时看不到对方创建的奖励
      const result = await pool.query(
        `SELECT * FROM reward_items WHERE parent_id IN (
           SELECT fp.parent_id FROM parent_children fp
           WHERE fp.child_id IN (
             SELECT cp.child_id FROM parent_children cp WHERE cp.parent_id = $1
           )
         ) AND is_active = true ORDER BY points ASC, created_at DESC`,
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

    // 校验归属：同一家庭的任意家长都可管理该奖励（多家长共管，口径与列表一致）
    const exists = await pool.query(
      `SELECT id FROM reward_items WHERE id = $1 AND parent_id IN ${familyParentIdsSubquery('$2')}`,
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
       WHERE id = $1 AND parent_id IN ${familyParentIdsSubquery('$2')} RETURNING id`,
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
 * 儿童兑换奖励（审核制：提交申请 → 家长审核通过后才扣积分）
 * 事务：校验奖励 → 校验积分充足（不扣）→ 写待审核兑换记录 → 通知家长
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

    // 2. 校验积分充足（审核通过时才真正扣减）
    const currentPoints = await getPoints(childId);
    if (currentPoints < reward.points) {
      throw new ValidationError(`积分不足，需要 ${reward.points} 积分，当前 ${currentPoints}`, 'INSUFFICIENT_POINTS');
    }

    // 3. 写待审核兑换记录（不扣积分）
    const insertRes = await client.query(
      `INSERT INTO reward_redemptions (child_id, reward_id, points_spent)
       VALUES ($1, $2, $3) RETURNING *`,
      [childId, rewardId, reward.points]
    );

    // 4. 通知家长审核
    try {
      await notifyParents(childId, 'reward', `孩子申请兑换「${reward.title}」（${reward.points}积分），请审核`, insertRes.rows[0].id, client);
    } catch (notifErr) {
      console.error('[notify] 兑换申请通知失败:', notifErr.message);
    }

    await client.query('COMMIT');
    res.status(201).json({
      success: true,
      data: {
        redemption: insertRes.rows[0],
        status: 'pending',
        remaining_points: currentPoints,
        message: '兑换申请已提交，等待家长审核通过后扣除积分',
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
        `SELECT rr.*, ri.title AS reward_title, ri.icon AS reward_icon,
                u.nickname AS child_nickname, rv.nickname AS reviewer_name
         FROM reward_redemptions rr
         INNER JOIN reward_items ri ON ri.id = rr.reward_id
         INNER JOIN users u ON u.id = rr.child_id
         LEFT JOIN users rv ON rv.id = rr.reviewer_id
         WHERE rr.child_id IN (SELECT child_id FROM parent_children WHERE parent_id = $1)
         ORDER BY rr.redeemed_at DESC`,
        [userId]
      );
    } else {
      result = await pool.query(
        `SELECT rr.*, ri.title AS reward_title, ri.icon AS reward_icon,
                rv.nickname AS reviewer_name
         FROM reward_redemptions rr
         INNER JOIN reward_items ri ON ri.id = rr.reward_id
         LEFT JOIN users rv ON rv.id = rr.reviewer_id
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
 * 家长审核兑换申请：通过 → 扣积分 + approved + 通知孩子
 * POST /api/rewards/redemptions/:id/approve
 */
export const approveRedemption = async (req, res, next) => {
  const client = await pool.connect();
  try {
    const redemptionId = parseInt(req.params.id, 10);

    await client.query('BEGIN');
    // 校验归属：该兑换记录属于当前家长所在家庭的奖励（多家长共管，口径与列表一致）
    const rec = await client.query(
      `SELECT rr.id, rr.child_id, rr.points_spent, rr.status, rr.reward_id, ri.title, ri.icon
       FROM reward_redemptions rr
       INNER JOIN reward_items ri ON ri.id = rr.reward_id
       WHERE rr.id = $1 AND ri.parent_id IN ${familyParentIdsSubquery('$2')}
       FOR UPDATE OF rr`,
      [redemptionId, req.user.id]
    );
    if (rec.rows.length === 0) throw new NotFoundError('兑换记录不存在或无权操作');
    const r = rec.rows[0];
    if (r.status !== 'pending') throw new ValidationError('该兑换申请已处理过');

    // 扣积分（此时才真正扣）
    const currentPoints = await getPoints(r.child_id);
    if (currentPoints < r.points_spent) {
      throw new ValidationError(`孩子积分不足，当前 ${currentPoints}，需要 ${r.points_spent}`, 'INSUFFICIENT_POINTS');
    }
    await deductPoints(r.child_id, r.points_spent, client, `兑换奖励: ${r.title}`, 'reward', redemptionId);

    await client.query(
      `UPDATE reward_redemptions
       SET status = 'approved', completed_at = NOW(),
           reviewer_id = $2, reviewed_at = NOW()
       WHERE id = $1`,
      [redemptionId, req.user.id]
    );

    // 通知孩子
    try {
      await notifyChild(r.child_id, 'reward', `「${r.title}」兑换已通过，扣除 ${r.points_spent} 积分`, redemptionId, client);
    } catch (notifErr) {
      console.error('[notify] 兑换通过通知失败:', notifErr.message);
    }

    await client.query('COMMIT');

    // 审计日志
    const actor = req.user;
    await logAudit(actor.id, actor.nickname || actor.username, 'approve', 'reward', redemptionId,
      `兑换审核通过「${r.title}」，扣除 ${r.points_spent} 积分`);

    res.json({ success: true, data: { id: redemptionId, status: 'approved', points_deducted: r.points_spent } });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
};

/**
 * 找到该兑换记录对应的「扣分流水」（用于判断拒绝/取消时是否退回积分）
 *
 * - 新记录：审核通过扣分时写入 point_ledger.redemption_id = 兑换记录 id，直接精确匹配；
 * - 旧记录（审核制改造前，提交即扣分）：redemption_id 为 NULL，只能按
 *   `兑换奖励: 标题` 兜底匹配，且仅在 pl.redemption_id IS NULL 时才允许走兜底，
 *   新记录不会被 LIKE 误命中；
 * - 防重复退：已存在同兑换（redemption_id 相同）或旧式同标题的 revert 流水时不退。
 */
async function findRewardDeduction(client, { childId, title, redemptionId, allowLegacy }) {
  const res = await client.query(
    `SELECT pl.id FROM point_ledger pl
     WHERE pl.child_id = $1
       AND pl.source_type = 'reward' AND pl.change_amount < 0
       AND (
         pl.redemption_id = $3
         OR ($4::boolean AND pl.redemption_id IS NULL AND pl.description LIKE '兑换奖励: ' || $2)
       )
       AND NOT EXISTS (
         SELECT 1 FROM point_ledger pl2
         WHERE pl2.child_id = pl.child_id
           AND pl2.source_type = 'revert' AND pl2.change_amount > 0
           AND (
             pl2.redemption_id = $3
             OR (
               pl2.redemption_id IS NULL
               AND (pl2.description LIKE '兑换拒绝退回: ' || $2 OR pl2.description LIKE '兑换取消退回: ' || $2)
             )
           )
           AND pl2.created_at > pl.created_at
       )
     ORDER BY (pl.redemption_id = $3) DESC, pl.id DESC
     LIMIT 1`,
    [childId, title, redemptionId, allowLegacy === true]
  );
  return res.rows[0] || null;
}

/** 迁移 028 上线时刻：redeemed_at 早于此刻的兑换记录，扣分流水没有 redemption_id，需走 LIKE 兜底 */
const LEGACY_REFUND_CUTOFF = new Date('2026-12-18T00:00:00+08:00');

/** 是否属于「扣分流水可能没有 redemption_id」的历史兑换（时间缺失时按兼容处理） */
function isLegacyRedemption(redeemedAt) {
  if (!redeemedAt) return true;
  const t = new Date(redeemedAt).getTime();
  return Number.isNaN(t) ? true : t < LEGACY_REFUND_CUTOFF.getTime();
}

/**
 * 家长拒绝兑换申请（不扣积分）
 * POST /api/rewards/redemptions/:id/reject
 */
export const rejectRedemption = async (req, res, next) => {
  const client = await pool.connect();
  try {
    const redemptionId = parseInt(req.params.id, 10);
    await client.query('BEGIN');
    const rec = await client.query(
      `SELECT rr.id, rr.child_id, rr.points_spent, rr.status, rr.reward_id, rr.redeemed_at, ri.title
       FROM reward_redemptions rr
       INNER JOIN reward_items ri ON ri.id = rr.reward_id
       WHERE rr.id = $1 AND ri.parent_id IN ${familyParentIdsSubquery('$2')}
       FOR UPDATE OF rr`,
      [redemptionId, req.user.id]
    );
    if (rec.rows.length === 0) throw new NotFoundError('兑换记录不存在或无权操作');
    const r = rec.rows[0];
    if (r.status !== 'pending') throw new ValidationError('该兑换申请已处理过');

    await client.query(
      `UPDATE reward_redemptions
       SET status = 'rejected', completed_at = NOW(),
           reviewer_id = $2, reviewed_at = NOW()
       WHERE id = $1`,
      [redemptionId, req.user.id]
    );

    // 检查该兑换是否已扣过积分（新记录按 redemption_id；审核制旧记录走 LIKE 兜底）
    const spentRow = await findRewardDeduction(client, {
      childId: r.child_id,
      title: r.title,
      redemptionId,
      allowLegacy: isLegacyRedemption(r.redeemed_at),
    });
    let refunded = 0;
    if (spentRow) {
      // 扣过分 → 拒绝时退回积分
      const balanceRes = await client.query(
        'SELECT points FROM users WHERE id = $1 FOR UPDATE',
        [r.child_id]
      );
      const current = balanceRes.rows[0]?.points ?? 0;
      const newBalance = current + r.points_spent;
      await client.query(
        'UPDATE users SET points = $1, updated_at = NOW() WHERE id = $2',
        [newBalance, r.child_id]
      );
      await client.query(
        `INSERT INTO point_ledger (child_id, change_amount, balance_after, source_type, description, redemption_id)
         VALUES ($1, $2, $3, 'revert', $4, $5)`,
        [r.child_id, r.points_spent, newBalance, `兑换拒绝退回: ${r.title}`, redemptionId]
      );
      refunded = r.points_spent;
    }
    await client.query('COMMIT');

    // 通知孩子
    try {
      await notifyChild(r.child_id, 'reward',
        refunded > 0 ? `「${r.title}」兑换申请未通过，${refunded} 积分已退回` : `「${r.title}」兑换申请未通过`,
        redemptionId);
    } catch (notifErr) {
      console.error('[notify] 兑换拒绝通知失败:', notifErr.message);
    }

    // 审计日志
    const actor = req.user;
    await logAudit(actor.id, actor.nickname || actor.username, 'reject', 'reward', redemptionId,
      refunded > 0 ? `拒绝兑换申请「${r.title}」，退回 ${refunded} 积分` : `拒绝兑换申请「${r.title}」`);

    res.json({ success: true, data: { id: redemptionId, status: 'rejected', refunded } });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
};

/**
 * 家长标记兑换完成/取消
 * body: { status: 'done' | 'cancelled' }
 */
export const completeRedemption = async (req, res, next) => {
  const client = await pool.connect();
  try {
    const redemptionId = parseInt(req.params.id, 10);
    const { status } = req.body;
    if (!['done', 'cancelled'].includes(status)) {
      throw new ValidationError('status 必须为 done 或 cancelled', 'INVALID_STATUS');
    }

    await client.query('BEGIN');
    // 校验该兑换记录属于当前家长所在家庭的奖励（多家长共管，口径与列表一致）
    const exists = await client.query(
      `SELECT rr.id, rr.child_id, rr.points_spent, rr.status, rr.redeemed_at, ri.title FROM reward_redemptions rr
       INNER JOIN reward_items ri ON ri.id = rr.reward_id
       WHERE rr.id = $1 AND ri.parent_id IN ${familyParentIdsSubquery('$2')}
       FOR UPDATE OF rr`,
      [redemptionId, req.user.id]
    );
    if (exists.rows.length === 0) {
      throw new NotFoundError('兑换记录不存在或无权操作');
    }
    const r = exists.rows[0];

    // 状态机收紧（此前不校验当前状态：已拒绝/已兑现都能被再改掉）：
    //   pending / approved → cancelled（待审核可撤回，已通过可取消并退积分）
    //   approved           → done（必须先审核通过扣分，才能标记兑现）
    //   rejected / done / cancelled 为终态，不允许再变更
    const STATUS_LABELS = { pending: '待审核', approved: '已通过', rejected: '已拒绝', done: '已兑现', cancelled: '已取消' };
    const allowedFrom = status === 'done' ? ['approved'] : ['pending', 'approved'];
    if (!allowedFrom.includes(r.status)) {
      throw new ValidationError(
        `该兑换记录当前状态为「${STATUS_LABELS[r.status] || r.status}」，不能标记为「${status === 'done' ? '已兑现' : '已取消'}」`,
        'INVALID_STATUS_TRANSITION'
      );
    }

    // 取消（cancelled）：若该兑换已扣过积分则退回（新记录按 redemption_id；旧记录走 LIKE 兜底）
    let refunded = 0;
    if (status === 'cancelled') {
      const spentRow = await findRewardDeduction(client, {
        childId: r.child_id,
        title: r.title,
        redemptionId,
        allowLegacy: isLegacyRedemption(r.redeemed_at),
      });
      if (spentRow) {
        const balanceRes = await client.query(
          'SELECT points FROM users WHERE id = $1 FOR UPDATE',
          [r.child_id]
        );
        const current = balanceRes.rows[0]?.points ?? 0;
        const newBalance = current + r.points_spent;
        await client.query(
          'UPDATE users SET points = $1, updated_at = NOW() WHERE id = $2',
          [newBalance, r.child_id]
        );
        await client.query(
          `INSERT INTO point_ledger (child_id, change_amount, balance_after, source_type, description, redemption_id)
           VALUES ($1, $2, $3, 'revert', $4, $5)`,
          [r.child_id, r.points_spent, newBalance, `兑换取消退回: ${r.title}`, redemptionId]
        );
        refunded = r.points_spent;
      }
    }

    const result = await client.query(
      `UPDATE reward_redemptions
       SET status = $1, completed_at = NOW(),
           reviewer_id = $3, reviewed_at = NOW()
       WHERE id = $2 RETURNING *`,
      [status, redemptionId, req.user.id]
    );
    await client.query('COMMIT');

    // 审计日志：兑现 / 取消
    const actor = req.user;
    await logAudit(
      actor.id, actor.nickname || actor.username,
      status === 'done' ? 'complete' : 'cancel', 'reward', redemptionId,
      status === 'done'
        ? `兑换「${r.title}」已兑现`
        : (refunded > 0 ? `取消兑换「${r.title}」，退回 ${refunded} 积分` : `取消兑换「${r.title}」`)
    );

    res.json({ success: true, data: { ...result.rows[0], refunded } });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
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
  approveRedemption,
  rejectRedemption,
};

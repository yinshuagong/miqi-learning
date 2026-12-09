// 徽章控制器
// GET /api/badges — 查询徽章列表（含当前用户可解锁的；家长可带 child_id 看孩子解锁状态）
// POST/PUT/DELETE /api/badges — 家长自定义徽章 CRUD

import { pool } from '../config/database.js';
import { NotFoundError, ForbiddenError, ValidationError } from '../middleware/errorHandler.js';

const REQUIREMENT_TYPES = ['habit_streak', 'questions_answered', 'tasks_completed', 'wrong_questions_mastered', 'pet_level'];

/**
 * GET /api/badges?child_id=X
 * 返回全部可见徽章 + 指定儿童（默认自己）的解锁状态
 */
export const listBadges = async (req, res, next) => {
  try {
    const { role, id: userId } = req.user;
    let childId = null;
    if (role === 'parent') {
      const { child_id } = req.query;
      childId = child_id ? parseInt(child_id, 10) : null;
      if (childId) {
        const bind = await pool.query(
          'SELECT 1 FROM parent_children WHERE parent_id = $1 AND child_id = $2',
          [userId, childId]
        );
        if (bind.rows.length === 0) {
          throw new ForbiddenError('该儿童不在您的绑定列表中');
        }
      }
    } else {
      childId = userId;
    }

    // 可见徽章：系统预设(parent_id IS NULL) + 当前家长自定义的（管理模式）
    // 或：系统预设 + 指定儿童绑定的家长自定义的（带 child_id 时）
    // 多家长共管同一个孩子时，管理模式也要能看到其他家长为该孩子创建的自定义徽章
    const badgesRes = await pool.query(
      `SELECT b.* FROM badges b
       WHERE b.parent_id IS NULL
          OR ($1::int IS NOT NULL AND b.parent_id IN (SELECT parent_id FROM parent_children WHERE child_id = $1))
          OR ($1::int IS NULL AND b.parent_id IN (
               SELECT p2.parent_id FROM parent_children p1
               INNER JOIN parent_children p2 ON p2.child_id = p1.child_id
               WHERE p1.parent_id = $2
             ))
       ORDER BY b.requirement_value ASC, b.id ASC`,
      [childId, userId]
    );

    // 解锁状态（仅指定了儿童时查询）
    const unlockedIds = new Set();
    if (childId && role !== 'parent') {
      const unlockedRes = await pool.query(
        'SELECT badge_id FROM user_badges WHERE child_id = $1',
        [childId]
      );
      unlockedRes.rows.forEach((r) => unlockedIds.add(r.badge_id));
    }

    const badges = badgesRes.rows.map((b) => ({
      id: b.id,
      name: b.name,
      description: b.description,
      icon: b.icon,
      requirement_type: b.requirement_type,
      requirement_value: b.requirement_value,
      points_reward: b.points_reward,
      custom: !!b.parent_id,
      unlocked: unlockedIds.has(b.id),
    }));

    res.json({
      success: true,
      data: {
        badges,
        total: badges.length,
        unlocked: badges.filter((b) => b.unlocked).length,
      },
    });
  } catch (err) {
    next(err);
  }
};

/** POST /api/badges — 家长创建自定义徽章 */
export const createBadge = async (req, res, next) => {
  try {
    if (req.user.role !== 'parent') {
      throw new ForbiddenError('只有家长可以创建徽章');
    }
    const { name, description = '', icon = '🏅', requirement_type, requirement_value, points_reward = 20 } = req.body;
    if (!name || !requirement_type || !requirement_value) {
      throw new ValidationError('名称、条件类型、条件值必填');
    }
    if (!REQUIREMENT_TYPES.includes(requirement_type)) {
      throw new ValidationError(`条件类型必须是 ${REQUIREMENT_TYPES.join(' / ')}`);
    }
    const value = parseInt(requirement_value, 10);
    if (!value || value < 1) {
      throw new ValidationError('条件值必须为正整数');
    }

    const result = await pool.query(
      `INSERT INTO badges (name, description, icon, requirement_type, requirement_value, points_reward, parent_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [name, description, icon, requirement_type, value, parseInt(points_reward, 10) || 20, req.user.id]
    );
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (err) {
    next(err);
  }
};

/** PUT /api/badges/:id — 家长编辑徽章（自己的自定义徽章 + 系统预设） */
export const updateBadge = async (req, res, next) => {
  try {
    if (req.user.role !== 'parent') {
      throw new ForbiddenError('只有家长可以编辑徽章');
    }
    const badgeId = parseInt(req.params.id, 10);
    const exists = await pool.query(
      `SELECT id FROM badges
       WHERE id = $1 AND (parent_id IS NULL OR parent_id IN (
         SELECT p2.parent_id FROM parent_children p1
         INNER JOIN parent_children p2 ON p2.child_id = p1.child_id
         WHERE p1.parent_id = $2
       ))`,
      [badgeId, req.user.id]
    );
    if (exists.rows.length === 0) {
      throw new NotFoundError('徽章不存在或不是您创建的');
    }
    const { name, description, icon, requirement_type, requirement_value, points_reward } = req.body;
    const result = await pool.query(
      `UPDATE badges SET
         name = COALESCE($1, name),
         description = COALESCE($2, description),
         icon = COALESCE($3, icon),
         requirement_type = COALESCE($4, requirement_type),
         requirement_value = COALESCE($5, requirement_value),
         points_reward = COALESCE($6, points_reward),
         updated_at = NOW()
       WHERE id = $7 RETURNING *`,
      [name ?? null, description ?? null, icon ?? null, requirement_type ?? null,
       requirement_value != null ? parseInt(requirement_value, 10) : null,
       points_reward != null ? parseInt(points_reward, 10) : null, badgeId]
    );
    res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    next(err);
  }
};

/** DELETE /api/badges/:id — 家长删除徽章（自己的自定义徽章 + 系统预设） */
export const deleteBadge = async (req, res, next) => {
  try {
    if (req.user.role !== 'parent') {
      throw new ForbiddenError('只有家长可以删除徽章');
    }
    const badgeId = parseInt(req.params.id, 10);
    const result = await pool.query(
      `DELETE FROM badges
       WHERE id = $1 AND (parent_id IS NULL OR parent_id IN (
         SELECT p2.parent_id FROM parent_children p1
         INNER JOIN parent_children p2 ON p2.child_id = p1.child_id
         WHERE p1.parent_id = $2
       )) RETURNING id`,
      [badgeId, req.user.id]
    );
    if (result.rows.length === 0) {
      throw new NotFoundError('徽章不存在或不是您创建的');
    }
    res.json({ success: true, data: { id: badgeId } });
  } catch (err) {
    next(err);
  }
};

export default { listBadges, createBadge, updateBadge, deleteBadge };

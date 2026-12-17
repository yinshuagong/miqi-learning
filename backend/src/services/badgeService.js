// 徽章服务：按条件类型统计孩子当前指标，解锁达标徽章并发放积分
//
// 徽章有 5 种条件类型（见 REQUIREMENT_TYPES）：
//   - habit_streak              按「单个习惯的连续打卡天数」，由习惯审核流程传入
//   - questions_answered        答题提交次数（question_attempts）
//   - tasks_completed           已通过审核的任务完成次数（task_completions.status='approved'）
//   - wrong_questions_mastered  已掌握的错题数（wrong_questions.is_mastered）
//   - pet_level                 宠物当前等级（pets.level）
//
// 解锁与发积分必须在业务事务内完成（传入事务 client），
// 这样徽章、积分流水、业务数据同生共死；ON CONFLICT DO NOTHING 保证同一徽章只发一次奖励。

import { awardPoints } from './pointService.js';

export const REQUIREMENT_TYPES = [
  'habit_streak',
  'questions_answered',
  'tasks_completed',
  'wrong_questions_mastered',
  'pet_level',
];

// 可按明细实时统计的 4 类；habit_streak 依赖具体习惯，由调用方算好 streak 传入
const METRIC_SQL = {
  questions_answered: `SELECT COUNT(*)::int AS value FROM question_attempts WHERE child_id = $1`,
  tasks_completed: `SELECT COUNT(*)::int AS value FROM task_completions WHERE child_id = $1 AND status = 'approved'`,
  wrong_questions_mastered: `SELECT COUNT(*)::int AS value FROM wrong_questions WHERE child_id = $1 AND is_mastered = true`,
  pet_level: `SELECT COALESCE((SELECT level FROM pets WHERE child_id = $1), 0)::int AS value`,
};

/**
 * 查询某类条件当前指标值
 * @param {import('pg').Pool|import('pg').PoolClient} conn - 数据库连接（事务内必须传 client）
 * @param {number} childId - 儿童 ID
 * @param {string} type - 条件类型
 * @returns {Promise<number>} 指标值；不支持的类型返回 0
 */
export const getBadgeMetric = async (conn, childId, type) => {
  const sql = METRIC_SQL[type];
  if (!sql) return 0;
  const result = await conn.query(sql, [childId]);
  return Number(result.rows[0]?.value) || 0;
};

/**
 * 解锁徽章
 *
 * @param {import('pg').PoolClient} conn - 事务 client（由调用方统一提交/回滚）
 * @param {number} childId - 儿童 ID
 * @param {Array<{type: string, value?: number}>} checks - 要检查的条件；value 不传时按明细实时统计
 * @returns {Promise<{new_badges: Array, points_earned: number, total: number|null}>}
 *          new_badges 为本次新解锁的徽章；points_earned 为徽章奖励积分；total 为发放后的总积分
 */
export const unlockBadges = async (conn, childId, checks = []) => {
  const newBadges = [];
  let pointsEarned = 0;
  let total = null;

  for (const check of checks) {
    const type = check?.type;
    if (!REQUIREMENT_TYPES.includes(type)) continue;
    const value = check.value !== undefined && check.value !== null
      ? Number(check.value)
      : await getBadgeMetric(conn, childId, type);
    if (!Number.isFinite(value)) continue;

    // 可见范围：系统预设（parent_id IS NULL）+ 孩子所在家庭的自定义徽章
    const badgeResult = await conn.query(
      `SELECT * FROM badges
       WHERE requirement_type = $1 AND requirement_value <= $2
         AND (parent_id IS NULL
              OR parent_id IN (SELECT parent_id FROM parent_children WHERE child_id = $3))
       ORDER BY requirement_value, id`,
      [type, value, childId]
    );

    for (const badge of badgeResult.rows) {
      const inserted = await conn.query(
        `INSERT INTO user_badges (child_id, badge_id)
         VALUES ($1, $2)
         ON CONFLICT (child_id, badge_id) DO NOTHING
         RETURNING id`,
        [childId, badge.id]
      );
      if (inserted.rows.length === 0) continue;

      total = await awardPoints(childId, badge.points_reward, `解锁徽章: ${badge.name}`, conn, 'badge');
      pointsEarned += badge.points_reward;
      newBadges.push({
        id: badge.id,
        name: badge.name,
        description: badge.description,
        icon: badge.icon,
        points_reward: badge.points_reward,
      });
    }
  }

  return { new_badges: newBadges, points_earned: pointsEarned, total };
};

export default { REQUIREMENT_TYPES, getBadgeMetric, unlockBadges };

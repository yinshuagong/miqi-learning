// 习惯控制器
// 处理习惯列表、打卡、统计及徽章解锁逻辑
// 积分相关操作统一委托给 pointService，后端权威

import { pool } from '../config/database.js';
import { awardPoints } from '../services/pointService.js';
import { logAudit } from '../services/auditService.js';
import { notifyParents } from '../services/notificationService.js';
import {
  NotFoundError,
  ForbiddenError,
  ValidationError,
} from '../middleware/errorHandler.js';

/**
 * 工具函数：将日期对象或字符串统一转为 YYYY-MM-DD 格式字符串
 * @param {Date|string} date - 日期对象或字符串
 * @returns {string} YYYY-MM-DD 格式日期字符串
 */
const formatDateStr = (date) => {
  if (typeof date === 'string') return date.slice(0, 10);
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * 计算指定儿童某个习惯的连续打卡天数
 *
 * 算法：
 *   1. 查询该儿童该习惯的所有打卡日期，按日期降序排列
 *   2. 从今天（或昨天，如果今天还没打卡）开始往前数
 *   3. 连续日期则 +1，遇到断档则停止
 *
 * @param {import('pg').Pool|import('pg').PoolClient} conn - 数据库连接（pool 或事务 client）
 * @param {number} childId - 儿童 ID
 * @param {number} habitId - 习惯 ID
 * @returns {Promise<number>} 连续打卡天数
 */
const calculateStreak = async (conn, childId, habitId) => {
  // 查询所有打卡日期，按日期降序
  const result = await conn.query(
    `SELECT checkin_date FROM habit_checkins
     WHERE habit_id = $1 AND child_id = $2
     ORDER BY checkin_date DESC`,
    [habitId, childId]
  );

  if (result.rows.length === 0) {
    return 0;
  }

  // 将日期统一转为 YYYY-MM-DD 字符串便于比较（本地时区）
  const checkinDates = result.rows.map((r) => formatDateStr(r.checkin_date));
  const today = formatDateStr(new Date());
  const yesterday = formatDateStr(new Date(Date.now() - 86400000));

  // 确定连续打卡的起始日期：今天或昨天
  let cursor;
  if (checkinDates[0] === today) {
    cursor = today;
  } else if (checkinDates[0] === yesterday) {
    // 今天还没打卡，从昨天开始数
    cursor = yesterday;
  } else {
    // 今天和昨天都没打卡，连续天数已断
    return 0;
  }

  // 从起始日期往前数连续天数
  let streak = 0;
  for (const dateStr of checkinDates) {
    if (dateStr === cursor) {
      streak += 1;
      // cursor 前移一天（本地日期运算）
      const d = new Date(cursor + 'T00:00:00');
      d.setDate(d.getDate() - 1);
      cursor = formatDateStr(d);
    } else {
      // 日期不连续，停止计数
      break;
    }
  }

  return streak;
};

/**
 * GET /api/habits — 获取习惯列表
 *
 * 家长视角：返回所有习惯 + 所有绑定儿童的今日打卡概况
 * 儿童视角：返回所有习惯 + 自己的今日打卡状态 + 连续打卡天数
 *
 * query: ?category=study|life|sport（可选，按分类筛选）
 */
export const getHabits = async (req, res, next) => {
  try {
    const { role, id: userId } = req.user;
    const { category } = req.query;
    // 注意：AND 前必须有空格，否则拼接成 trueAND 导致 SQL 语法错误
    // 两个分支中 category 都是第 2 个参数（$1=userId/childId）
    const categoryFilter = category ? ' AND h.category = $2' : '';

    let habits;
    if (role === 'child') {
      // ---- 儿童视角：只显示自己家长创建的习惯 ----
      const params = [userId];
      if (category) params.push(category);
      const habitsResult = await pool.query(
        `SELECT h.* FROM habits h
         INNER JOIN parent_children pc ON pc.parent_id = h.parent_id
         WHERE pc.child_id = $1 AND h.is_active = true${categoryFilter}
         ORDER BY h.sort_order ASC, h.id ASC`,
        params
      );
      habits = habitsResult.rows;
    } else {
      // ---- 家长视角：显示「我绑定孩子所属家庭」创建的习惯 ----
      // 注意：不能写成 h.parent_id = $1。多个家长共管同一个孩子时
      // （如 admin 与 zsj 都绑定米奇同学），习惯由其中一位家长创建，
      // 若只按当前登录家长的 id 过滤，另一位家长进来会是空列表。
      const params = [userId];
      if (category) params.push(category);
      const habitsResult = await pool.query(
        `SELECT h.* FROM habits h
         WHERE h.parent_id IN (
           SELECT fp.parent_id FROM parent_children fp
           WHERE fp.child_id IN (
             SELECT cp.child_id FROM parent_children cp WHERE cp.parent_id = $1
           )
         ) AND h.is_active = true${categoryFilter}
         ORDER BY h.sort_order ASC, h.id ASC`,
        params
      );
      habits = habitsResult.rows;
    }

    if (role === 'child') {
      // ---- 儿童视角：附加自己的今日打卡状态 + 连续打卡天数 ----
      const childId = userId;
      const habitsWithData = [];

      for (const habit of habits) {
        // 查询今日已通过审核的打卡次数 + 待审核次数（多次打卡 + 审核模式）
        const checkinResult = await pool.query(
          `SELECT
             COALESCE(SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END), 0)::int AS approved_cnt,
             COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0)::int AS pending_cnt
           FROM habit_checkins
           WHERE habit_id = $1 AND child_id = $2 AND checkin_date = $3`,
          [habit.id, childId, formatDateStr(new Date())]
        );
        const todayCount = parseInt(checkinResult.rows[0].approved_cnt, 10);
        const pendingCount = parseInt(checkinResult.rows[0].pending_cnt, 10);
        const checkedToday = todayCount > 0;

        // 计算连续打卡天数
        const streak = await calculateStreak(pool, childId, habit.id);

        habitsWithData.push({
          ...habit,
          checked_today: checkedToday,
          today_count: todayCount,
          pending_count: pendingCount,
          daily_limit: habit.daily_limit ?? 3,
          points: habit.points ?? 10,
          streak,
        });
      }

      return res.json({
        success: true,
        data: { habits: habitsWithData },
      });
    }

    // ---- 家长视角：附加所有绑定儿童的打卡概况 ----

    // 查询当前家长绑定的所有儿童
    const childrenResult = await pool.query(
      `SELECT u.id, u.nickname FROM users u
       INNER JOIN parent_children pc ON pc.child_id = u.id
       WHERE pc.parent_id = $1
       ORDER BY u.id ASC`,
      [userId]
    );
    const children = childrenResult.rows;

    const habitsWithData = [];

    for (const habit of habits) {
      const childrenCheckins = [];

      for (const child of children) {
        // 查询该儿童今日是否已打卡此习惯
        const checkinResult = await pool.query(
          `SELECT id FROM habit_checkins
           WHERE habit_id = $1 AND child_id = $2 AND checkin_date = $3`,
          [habit.id, child.id, formatDateStr(new Date())]
        );
        const checkedToday = checkinResult.rows.length > 0;

        // 计算该儿童的连续打卡天数
        const streak = await calculateStreak(pool, child.id, habit.id);

        childrenCheckins.push({
          child_id: child.id,
          nickname: child.nickname,
          checked_today: checkedToday,
          streak,
        });
      }

      habitsWithData.push({
        ...habit,
        children: childrenCheckins,
      });
    }

    return res.json({
      success: true,
      data: { habits: habitsWithData },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/habits/:id/checkin — 习惯打卡（仅儿童）
 *
 * 完整流程（全部在事务中执行）：
 *   1. 查习惯是否存在
 *   2. 防重复：查今日是否已打卡
 *   3. 如已存在返回 400 "今日已打卡"
 *   4. 插入 habit_checkins 记录
 *   5. 计算该习惯的连续打卡天数
 *   6. 检查是否解锁新徽章（requirement_type='habit_streak'，比对 requirement_value）
 *   7. 如解锁，插入 user_badges（防重复），调用 pointService.awardPoints 发放徽章积分
 *   8. 全部在事务中执行，出错回滚
 */
export const checkinHabit = async (req, res, next) => {
  const client = await pool.connect();

  try {
    const habitId = parseInt(req.params.id, 10);
    if (Number.isNaN(habitId)) {
      throw new ValidationError('习惯 ID 必须为数字', 'INVALID_HABIT_ID');
    }

    const childId = req.user.id;

    await client.query('BEGIN');

    // 1. 查习惯是否存在（行锁防止并发修改）
    const habitResult = await client.query(
      'SELECT id, name, points, daily_limit FROM habits WHERE id = $1 FOR UPDATE',
      [habitId]
    );

    if (habitResult.rows.length === 0) {
      throw new NotFoundError('习惯不存在', 'HABIT_NOT_FOUND');
    }

    const habit = habitResult.rows[0];

    // 2. 查今日打卡次数（pending 也占额度，防止无限刷；rejected 不占可重打）
    const countResult = await client.query(
      `SELECT COUNT(*) AS cnt FROM habit_checkins
       WHERE habit_id = $1 AND child_id = $2 AND checkin_date = $3 AND status IN ('pending', 'approved')`,
      [habitId, childId, formatDateStr(new Date())]
    );

    const dailyLimit = habit.daily_limit ?? 3;
    if (parseInt(countResult.rows[0].cnt, 10) >= dailyLimit) {
      // 3. 今日已达上限，拒绝继续打卡
      throw new ValidationError(`今日打卡已达上限（${dailyLimit} 次）`, 'HABIT_LIMIT_REACHED');
    }

    // 4. 插入打卡记录（pending，待家长审核；打卡积分在审核通过后发放）
    await client.query(
      `INSERT INTO habit_checkins (habit_id, child_id, checkin_date, status)
       VALUES ($1, $2, $3, 'pending')`,
      [habitId, childId, formatDateStr(new Date())]
    );

    // 通知绑定家长：有习惯打卡待审核
    try {
      const child = await client.query('SELECT nickname FROM users WHERE id = $1', [childId]);
      const childName = child.rows[0]?.nickname || '孩子';
      const habitPoints = habit.points ?? 10;
      await notifyParents(
        childId,
        'review',
        `${childName} 打卡了习惯「${habit.name}」（+${habitPoints}积分），等待审核`,
        null,
        client
      );
    } catch (notifErr) {
      // 通知失败不影响主流程
      console.error('[notify] 习惯通知失败:', notifErr.message);
    }

    const habitPoints = habit.points ?? 10;

    // 5. 计算该习惯的连续打卡天数（此时今日记录已插入，streak 包含今天）
    const streak = await calculateStreak(client, childId, habitId);

    // 6. 检查是否解锁新徽章
    // 查找所有 requirement_type='habit_streak' 且 requirement_value <= 当前连续天数的徽章
    const badgeResult = await client.query(
      `SELECT * FROM badges
       WHERE requirement_type = 'habit_streak' AND requirement_value <= $1
         AND (parent_id IS NULL
              OR parent_id IN (SELECT parent_id FROM parent_children WHERE child_id = $2))`,
      [streak, childId]
    );

    const newBadges = [];
    let pointsEarned = 0;

    for (const badge of badgeResult.rows) {
      // 7. 防重复：先查是否已拥有该徽章
      const ownedResult = await client.query(
        `SELECT id FROM user_badges WHERE child_id = $1 AND badge_id = $2`,
        [childId, badge.id]
      );

      if (ownedResult.rows.length > 0) {
        // 已拥有，跳过
        continue;
      }

      // 插入 user_badges 记录
      await client.query(
        `INSERT INTO user_badges (child_id, badge_id) VALUES ($1, $2)`,
        [childId, badge.id]
      );

      // 发放徽章奖励积分（复用当前事务）
      await awardPoints(
        childId,
        badge.points_reward,
        `解锁徽章: ${badge.name}`,
        client
      );

      pointsEarned += badge.points_reward;
      newBadges.push({
        id: badge.id,
        name: badge.name,
        description: badge.description,
        icon: badge.icon,
        points_reward: badge.points_reward,
      });
    }

    // 查询当前总积分
    const pointsResult = await client.query(
      'SELECT points FROM users WHERE id = $1',
      [childId]
    );
    const totalPoints = pointsResult.rows[0].points;

    // 8. 提交事务
    await client.query('COMMIT');

    return res.json({
      success: true,
      data: {
        message:
          newBadges.length > 0 ? '打卡成功，解锁了新徽章！' : `打卡成功，家长审核通过后 +${habitPoints} 积分`,
        streak,
        new_badges: newBadges,
        points_earned: pointsEarned,
        habit_points: habitPoints,
        total_points: totalPoints,
      },
    });
  } catch (err) {
    // 出错回滚
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
};

/**
 * GET /api/habits/statistics — 打卡统计
 *
 * 家长可指定 child_id 查看某个绑定儿童；儿童只能查看自己
 * period: week（最近7天每天打卡数）或 month（最近30天按周分组打卡数）
 *
 * 返回每个习惯的连续打卡天数 + 总打卡天数
 */
export const getStatistics = async (req, res, next) => {
  try {
    const { role, id: userId } = req.user;
    const { child_id: childIdParam, period = 'week' } = req.query;

    // 确定要查看的儿童 ID
    let childId;

    if (role === 'child') {
      // 儿童只能查看自己
      childId = userId;
    } else {
      // 家长：可指定查看某个绑定儿童
      if (!childIdParam) {
        throw new ValidationError(
          '家长需指定 child_id 参数',
          'CHILD_ID_REQUIRED'
        );
      }
      childId = parseInt(childIdParam, 10);
      if (Number.isNaN(childId)) {
        throw new ValidationError('child_id 必须为数字', 'INVALID_CHILD_ID');
      }

      // 校验该儿童是否绑定在当前家长名下
      const bindCheck = await pool.query(
        `SELECT id FROM parent_children WHERE parent_id = $1 AND child_id = $2`,
        [userId, childId]
      );
      if (bindCheck.rows.length === 0) {
        throw new ForbiddenError(
          '该儿童不在您的绑定列表中',
          'CHILD_NOT_BOUND'
        );
      }
    }

    // 校验 period 参数（all = 全部时间，用于徽章统计）
    if (!['week', 'month', 'all'].includes(period)) {
      throw new ValidationError(
        'period 参数仅支持 week、month 或 all',
        'INVALID_PERIOD'
      );
    }

    // 查询每日 / 每周打卡统计
    let dailyResult;
    if (period === 'week') {
      // 最近7天每天的打卡数
      dailyResult = await pool.query(
        `SELECT
           d::date AS date,
           COALESCE(COUNT(hc.id), 0) AS count
         FROM generate_series(
           $2::date - INTERVAL '6 days',
           $2::date,
           '1 day'
         ) AS d
         LEFT JOIN habit_checkins hc
           ON hc.checkin_date = d::date AND hc.child_id = $1
         GROUP BY d
         ORDER BY d ASC`,
        [childId, formatDateStr(new Date())]
      );
    } else {
      // 最近30天按周分组的打卡数
      dailyResult = await pool.query(
        `SELECT
           date_trunc('week', d::date)::date AS week_start,
           (date_trunc('week', d::date) + INTERVAL '6 days')::date AS week_end,
           COALESCE(COUNT(hc.id), 0) AS count
         FROM generate_series(
           $2::date - INTERVAL '29 days',
           $2::date,
           '1 day'
         ) AS d
         LEFT JOIN habit_checkins hc
           ON hc.checkin_date = d::date AND hc.child_id = $1
         GROUP BY week_start, week_end
         ORDER BY week_start ASC`,
        [childId, formatDateStr(new Date())]
      );
    }

    // 查询每个习惯的连续打卡天数和总打卡天数（限定该儿童家长创建的习惯）
    const habitsResult = await pool.query(
      `SELECT h.* FROM habits h
       INNER JOIN parent_children pc ON pc.parent_id = h.parent_id
       WHERE pc.child_id = $1 AND h.is_active = true
       ORDER BY h.sort_order ASC, h.id ASC`,
      [childId]
    );

    const habitStats = [];
    for (const habit of habitsResult.rows) {
      // 连续打卡天数
      const streak = await calculateStreak(pool, childId, habit.id);

      // 总打卡天数
      const totalResult = await pool.query(
        `SELECT COUNT(*) AS total FROM habit_checkins
         WHERE habit_id = $1 AND child_id = $2`,
        [habit.id, childId]
      );

      habitStats.push({
        habit: {
          id: habit.id,
          name: habit.name,
          category: habit.category,
          icon: habit.icon,
        },
        streak,
        total_checkins: parseInt(totalResult.rows[0].total, 10),
      });
    }

    // 构建 daily 数组（week 和 month 的条目结构不同）
    const daily = dailyResult.rows.map((row) => {
      if (period === 'week') {
        return {
          date: formatDateStr(row.date),
          count: parseInt(row.count, 10),
        };
      }
      return {
        week_start: formatDateStr(row.week_start),
        week_end: formatDateStr(row.week_end),
        count: parseInt(row.count, 10),
      };
    });

    return res.json({
      success: true,
      data: {
        statistics: {
          daily,
          habits: habitStats,
        },
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * 家长创建习惯
 * body: { name, category, icon?, description?, sort_order? }
 */
export const createHabit = async (req, res, next) => {
  try {
    const { name, category, icon = 'star', description = '', sort_order = 0, points = 10, daily_limit = 3 } = req.body;
    const result = await pool.query(
      `INSERT INTO habits (parent_id, name, category, icon, description, points, daily_limit, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [req.user.id, name, category, icon, description, points, daily_limit, sort_order]
    );
    // 操作日志
    const actor = req.user;
    await logAudit(actor.id, actor.nickname || actor.username, 'create', 'habit', result.rows[0].id,
      `创建习惯「${name}」（+${points}积分/次，每日${daily_limit}次）`);
    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (err) {
    next(err);
  }
};

/**
 * 家长编辑习惯
 */
export const updateHabit = async (req, res, next) => {
  try {
    const habitId = parseInt(req.params.id, 10);
    const { name, category, icon, description, points, daily_limit, sort_order } = req.body;

    const exists = await pool.query(
      'SELECT id FROM habits WHERE id = $1 AND parent_id = $2',
      [habitId, req.user.id]
    );
    if (exists.rows.length === 0) {
      throw new NotFoundError('习惯不存在或无权修改');
    }

    const result = await pool.query(
      `UPDATE habits
       SET name = COALESCE($1, name),
           category = COALESCE($2, category),
           icon = COALESCE($3, icon),
           description = COALESCE($4, description),
           points = COALESCE($5, points),
           daily_limit = COALESCE($6, daily_limit),
           sort_order = COALESCE($7, sort_order),
           updated_at = NOW()
       WHERE id = $8 RETURNING *`,
      [name ?? null, category ?? null, icon ?? null, description ?? null, points ?? null, daily_limit ?? null, sort_order ?? null, habitId]
    );
    // 操作日志
    const actor = req.user;
    await logAudit(actor.id, actor.nickname || actor.username, 'update', 'habit', habitId,
      `修改习惯「${name || result.rows[0]?.name || habitId}」`);
    res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    next(err);
  }
};

/**
 * 家长删除习惯（软删）
 */
export const deleteHabit = async (req, res, next) => {
  try {
    const habitId = parseInt(req.params.id, 10);
    const result = await pool.query(
      `UPDATE habits SET is_active = false, updated_at = NOW()
       WHERE id = $1 AND parent_id = $2 RETURNING id`,
      [habitId, req.user.id]
    );
    if (result.rows.length === 0) {
      throw new NotFoundError('习惯不存在或无权删除');
    }
    // 操作日志
    const actor = req.user;
    await logAudit(actor.id, actor.nickname || actor.username, 'delete', 'habit', habitId,
      `删除习惯 #${habitId}`);
    res.json({ success: true, data: { id: habitId, deleted: true } });
  } catch (err) {
    next(err);
  }
};

export default {
  getHabits,
  checkinHabit,
  getStatistics,
  createHabit,
  updateHabit,
  deleteHabit,
};

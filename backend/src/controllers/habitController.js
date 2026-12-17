// 习惯控制器
// 处理习惯列表、打卡、统计及徽章解锁逻辑
// 积分相关操作统一委托给 pointService，后端权威

import { pool } from '../config/database.js';
import { awardPoints } from '../services/pointService.js';
import { logAudit } from '../services/auditService.js';
import { notifyParents, runNotificationHook } from '../services/notificationService.js';
import { cancelSourceReminders, createReviewReminder, runReminderHook } from '../services/reminderService.js';
import { formatBusinessDate, getCurrentWeekRange } from '../utils/businessDate.js';
import { familyParentIdsSubquery } from '../utils/familyAccess.js';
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
  return formatBusinessDate(date);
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
    `SELECT DISTINCT checkin_date FROM habit_checkins
     WHERE habit_id = $1 AND child_id = $2 AND status = 'approved'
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

export const unlockHabitBadges = async (conn, childId, habitId, currentStreak = null) => {
  const streak = currentStreak ?? await calculateStreak(conn, childId, habitId);
  const badgeResult = await conn.query(
    `SELECT * FROM badges
     WHERE requirement_type = 'habit_streak' AND requirement_value <= $1
       AND (parent_id IS NULL
            OR parent_id IN (SELECT parent_id FROM parent_children WHERE child_id = $2))
     ORDER BY requirement_value, id`,
    [streak, childId]
  );

  const newBadges = [];
  let pointsEarned = 0;
  let total = null;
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
  return { new_badges: newBadges, points_earned: pointsEarned, streak, total };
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
         LEFT JOIN checkin_item_orders o
           ON o.child_id = $1 AND o.item_type = 'habit' AND o.item_id = h.id
         INNER JOIN parent_children pc ON pc.parent_id = h.parent_id
         WHERE pc.child_id = $1 AND h.is_active = true${categoryFilter}
         ORDER BY COALESCE(o.sort_order, h.sort_order, 0) ASC, h.id ASC`,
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
      // ---- 儿童视角：附加自己的今日打卡状态 + 连续打卡天数 + 本周打卡情况 ----
      const childId = userId;
      const habitsWithData = [];

      // 本周（周一至周日）的起止日期，用于周格子展示
      const weekRange = getCurrentWeekRange();
      const habitIds = habits.map((h) => h.id);

      // 一次性批量查询所有习惯本周的打卡情况，避免逐习惯查询造成 N+1
      // 语义：只有 approved 算「打卡成功」；pending 单独计数，前端显示为待确认小圆点
      let weekRows = [];
      if (habitIds.length > 0) {
        const weekResult = await pool.query(
          `SELECT habit_id,
                  checkin_date,
                  COUNT(*) FILTER (WHERE status = 'approved')::int AS approved_cnt,
                  COUNT(*) FILTER (WHERE status = 'pending')::int AS pending_cnt
           FROM habit_checkins
           WHERE child_id = $1
             AND habit_id = ANY($2::int[])
             AND checkin_date >= $3::date
             AND checkin_date <= $4::date
             AND status IN ('approved', 'pending')
           GROUP BY habit_id, checkin_date`,
          [childId, habitIds, weekRange.start, weekRange.end]
        );
        weekRows = weekResult.rows;
      }

      // 建立 habit_id -> { 'YYYY-MM-DD': {approved, pending} } 索引
      const weekIndex = new Map();
      for (const row of weekRows) {
        const key = String(row.habit_id);
        if (!weekIndex.has(key)) weekIndex.set(key, new Map());
        weekIndex.get(key).set(formatDateStr(row.checkin_date), {
          approved: parseInt(row.approved_cnt, 10) || 0,
          pending: parseInt(row.pending_cnt, 10) || 0,
        });
      }

      for (const habit of habits) {
        // 查询今日已通过审核的打卡次数 + 待审核次数（多次打卡 + 审核模式）
        const checkinResult = await pool.query(
          `SELECT
             COALESCE(SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END), 0)::int AS approved_cnt,
             COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0)::int AS pending_cnt,
             COALESCE(
               JSON_AGG(
                 JSON_BUILD_OBJECT('id', id, 'created_at', created_at)
                 ORDER BY created_at DESC, id DESC
               ) FILTER (WHERE status = 'pending'),
               '[]'::json
             ) AS pending_records
           FROM habit_checkins
           WHERE habit_id = $1 AND child_id = $2 AND checkin_date = $3`,
          [habit.id, childId, formatDateStr(new Date())]
        );
        const todayCount = parseInt(checkinResult.rows[0].approved_cnt, 10);
        const pendingCount = parseInt(checkinResult.rows[0].pending_cnt, 10);
        const pendingRecords = checkinResult.rows[0].pending_records || [];
        const checkedToday = todayCount > 0;

        // 计算连续打卡天数
        const streak = await calculateStreak(pool, childId, habit.id);

        habitsWithData.push({
          ...habit,
          checked_today: checkedToday,
          today_count: todayCount,
          pending_count: pendingCount,
          pending_records: pendingRecords,
          daily_limit: habit.daily_limit ?? 3,
          points: habit.points ?? 10,
          streak,

          // 本周 7 天打卡情况（周一到周日）
          week: weekRange.days.map((day) => {
            const stat = (weekIndex.get(String(habit.id)) || new Map()).get(day.date);
            return {
              date: day.date,
              weekday: day.weekday,
              approved: stat ? stat.approved : 0,
              pending: stat ? stat.pending : 0,
              is_today: day.date === weekRange.today,
              is_future: day.date > weekRange.today,
            };
          }),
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

    // 本周（周一至周日）的起止日期，用于家长端周格子展示
    const weekRange = getCurrentWeekRange();
    const habitIds = habits.map((h) => h.id);
    const childIds = children.map((c) => c.id);

    // 一次批量查询「所有孩子 × 所有习惯」本周的打卡情况，避免 N+1
    let weekRows = [];
    if (habitIds.length > 0 && childIds.length > 0) {
      const weekResult = await pool.query(
        `SELECT child_id,
                habit_id,
                checkin_date,
                COUNT(*) FILTER (WHERE status = 'approved')::int AS approved_cnt,
                COUNT(*) FILTER (WHERE status = 'pending')::int AS pending_cnt
         FROM habit_checkins
         WHERE child_id = ANY($1::int[])
           AND habit_id = ANY($2::int[])
           AND checkin_date >= $3::date
           AND checkin_date <= $4::date
           AND status IN ('approved', 'pending')
         GROUP BY child_id, habit_id, checkin_date`,
        [childIds, habitIds, weekRange.start, weekRange.end]
      );
      weekRows = weekResult.rows;
    }

    // 建立 "childId:habitId" -> { 'YYYY-MM-DD': {approved, pending} } 索引
    const weekIndex = new Map();
    for (const row of weekRows) {
      const key = `${row.child_id}:${row.habit_id}`;
      if (!weekIndex.has(key)) weekIndex.set(key, new Map());
      weekIndex.get(key).set(formatDateStr(row.checkin_date), {
        approved: parseInt(row.approved_cnt, 10) || 0,
        pending: parseInt(row.pending_cnt, 10) || 0,
      });
    }

    const habitsWithData = [];

    for (const habit of habits) {
      const childrenCheckins = [];

      for (const child of children) {
        // 查询该儿童今日是否已打卡此习惯
        const checkinResult = await pool.query(
          `SELECT id FROM habit_checkins
           WHERE habit_id = $1 AND child_id = $2 AND checkin_date = $3
             AND status IN ('pending', 'approved')`,
          [habit.id, child.id, weekRange.today]
        );
        const checkedToday = checkinResult.rows.length > 0;

        // 计算该儿童的连续打卡天数
        const streak = await calculateStreak(pool, child.id, habit.id);

        // 本周 7 天打卡情况（每个孩子一列）
        const statMap = weekIndex.get(`${child.id}:${habit.id}`) || new Map();

        childrenCheckins.push({
          child_id: child.id,
          nickname: child.nickname,
          checked_today: checkedToday,
          streak,
          week: weekRange.days.map((day) => {
            const stat = statMap.get(day.date);
            return {
              date: day.date,
              weekday: day.weekday,
              approved: stat ? stat.approved : 0,
              pending: stat ? stat.pending : 0,
              is_today: day.date === weekRange.today,
              is_future: day.date > weekRange.today,
            };
          }),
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
 *   4. 插入 habit_checkins 记录并创建审核提醒
 *   5. 审核通过后发放打卡积分并解锁连续打卡徽章
 *   6. 全部在事务中执行，出错回滚
 */
export const checkinHabit = async (req, res, next) => {
  const client = await pool.connect();

  try {
    const habitId = parseInt(req.params.id, 10);
    if (Number.isNaN(habitId)) {
      throw new ValidationError('习惯 ID 必须为数字', 'INVALID_HABIT_ID');
    }

    const childId = req.user.id;
    const today = formatDateStr(new Date());

    await client.query('BEGIN');

    // 1. 查习惯是否存在（行锁防止并发修改）
    const habitResult = await client.query(
      `SELECT h.id, h.name, h.points, h.daily_limit, h.is_active
       FROM habits h
       WHERE h.id = $1
         AND h.parent_id IN (SELECT parent_id FROM parent_children WHERE child_id = $2)
       FOR UPDATE OF h`,
      [habitId, childId]
    );

    if (habitResult.rows.length === 0) {
      throw new NotFoundError('习惯不存在', 'HABIT_NOT_FOUND');
    }

    const habit = habitResult.rows[0];
    if (!habit.is_active) {
      throw new ValidationError('该习惯已停用，无法打卡', 'HABIT_INACTIVE');
    }

    // 2. 查今日打卡次数（pending/approved 占额度；rejected/cancelled 不占，可重新打卡）
    const countResult = await client.query(
      `SELECT COUNT(*) AS cnt FROM habit_checkins
       WHERE habit_id = $1 AND child_id = $2 AND checkin_date = $3 AND status IN ('pending', 'approved')`,
      [habitId, childId, today]
    );

    const dailyLimit = habit.daily_limit ?? 3;
    if (parseInt(countResult.rows[0].cnt, 10) >= dailyLimit) {
      // 3. 今日已达上限，拒绝继续打卡
      throw new ValidationError(`今日打卡已达上限（${dailyLimit} 次）`, 'HABIT_LIMIT_REACHED');
    }

    // 4. 插入打卡记录（pending，待家长审核；打卡积分在审核通过后发放）
    const checkin = await client.query(
      `INSERT INTO habit_checkins (habit_id, child_id, checkin_date, status)
       VALUES ($1, $2, $3, 'pending')
       RETURNING id`,
      [habitId, childId, today]
    );

    const child = await client.query('SELECT nickname FROM users WHERE id = $1', [childId]);
    const childName = child.rows[0]?.nickname || '孩子';
    await runReminderHook(client, () => createReviewReminder(client, {
      childId,
      kind: 'habit',
      sourceId: checkin.rows[0].id,
      childName,
      sourceName: habit.name,
    }));

    // 通知绑定家长：有习惯打卡待审核
    await runNotificationHook(client, async () => {
      const habitPoints = habit.points ?? 10;
      await notifyParents(
        childId,
        'review',
        `${childName} 打卡了习惯「${habit.name}」（+${habitPoints}积分），等待审核`,
        null,
        client
      );
    });

    const habitPoints = habit.points ?? 10;

    // 提交时只创建待审核记录；积分和徽章在家长审核通过后发放
    await client.query('COMMIT');

    return res.json({
      success: true,
      data: {
        message: '打卡成功，等待家长审核',
        record_id: checkin.rows[0].id,
        new_badges: [],
        points_earned: 0,
        habit_points: habitPoints,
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
             AND hc.status IN ('pending', 'approved')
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
             AND hc.status IN ('pending', 'approved')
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
         WHERE habit_id = $1 AND child_id = $2
           AND status IN ('pending', 'approved')`,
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

    // 归属口径与列表一致：同一家庭的任意家长都可管理该习惯（多家长共管）
    const exists = await pool.query(
      `SELECT id FROM habits WHERE id = $1 AND parent_id IN ${familyParentIdsSubquery('$2')}`,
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
       WHERE id = $1 AND parent_id IN ${familyParentIdsSubquery('$2')} RETURNING id`,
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

export const reorderHabits = async (req, res, next) => {
  const client = await pool.connect();

  try {
    const childId = req.user.id;
    const ids = Array.isArray(req.body.ids) ? req.body.ids.map((id) => Number(id)) : [];
    if (ids.length === 0 || ids.length > 500 || ids.some((id) => !Number.isInteger(id) || id <= 0) || new Set(ids).size !== ids.length) {
      throw new ValidationError('习惯顺序格式无效', 'INVALID_HABIT_ORDER');
    }

    await client.query('BEGIN');
    const visible = await client.query(
      `SELECT h.id FROM habits h
       WHERE h.id = ANY($1::int[])
         AND h.is_active = true
         AND h.parent_id IN (SELECT parent_id FROM parent_children WHERE child_id = $2)`,
      [ids, childId]
    );
    if (visible.rowCount !== ids.length) {
      throw new ValidationError('习惯列表已变化，请刷新后重试', 'HABIT_ORDER_STALE');
    }

    await client.query(
      `INSERT INTO checkin_item_orders (child_id, item_type, item_id, sort_order, updated_at)
       SELECT $1, 'habit', item_id, position - 1, NOW()
       FROM unnest($2::int[]) WITH ORDINALITY AS ordered(item_id, position)
       ON CONFLICT (child_id, item_type, item_id)
       DO UPDATE SET sort_order = EXCLUDED.sort_order, updated_at = NOW()`,
      [childId, ids]
    );

    await client.query('COMMIT');
    return res.json({ success: true, data: { updated: ids.length } });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
};

export default {
  getHabits,
  checkinHabit,
  getStatistics,
  createHabit,
  updateHabit,
  deleteHabit,
  reorderHabits,
};

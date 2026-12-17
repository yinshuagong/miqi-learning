// 学习报告控制器
// 处理每日/每周学习报告、错题统计、薄弱知识点分析
// 数据均从 question_attempts / task_completions / habit_checkins 等明细表实时聚合

import { pool } from '../config/database.js';
import {
  NotFoundError,
  ForbiddenError,
  ValidationError,
} from '../middleware/errorHandler.js';

// 答题积分估算：每答对一题奖励的积分（与 questions.points 默认 10 对齐，这里取均值估算）
const POINTS_PER_CORRECT = 10;
// 学习时长估算：每道题约 2 分钟
const MINUTES_PER_QUESTION = 2;

/**
 * 工具函数：将任意输入规范化为 YYYY-MM-DD 格式的日期字符串
 * 不合法时抛出 ValidationError
 *
 * @param {string|undefined} input - 输入日期字符串
 * @returns {string} YYYY-MM-DD 格式日期
 */
// 本地时区日期格式化（东八区，禁用 toISOString 避免日期错位一天）
const localDateStr = (d) => {
  const dt = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(dt.getTime())) return null;
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
};

const normalizeDate = (input) => {
  if (!input) {
    return localDateStr(new Date());
  }
  const date = new Date(input);
  if (Number.isNaN(date.getTime())) {
    throw new ValidationError('日期格式无效，请使用 YYYY-MM-DD', 'INVALID_DATE');
  }
  // 解析 YYYY-MM-DD 时按本地时区解析，避免 new Date('2026-08-10') 被当作 UTC 零点
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(input))) {
    const [y, m, d] = String(input).split('-').map(Number);
    return localDateStr(new Date(y, m - 1, d));
  }
  return localDateStr(date);
};

/**
 * 校验家长是否拥有对该儿童的访问权限
 * 查询 parent_children 关系表，若不存在关系则抛出 ForbiddenError
 *
 * @param {number} parentId - 家长用户 ID
 * @param {number} childId  - 儿童 ID
 * @returns {Promise<void>}
 */
const assertParentOwnsChild = async (parentId, childId) => {
  const result = await pool.query(
    'SELECT id FROM parent_children WHERE parent_id = $1 AND child_id = $2',
    [parentId, childId]
  );
  if (result.rows.length === 0) {
    throw new ForbiddenError('无权查看该儿童的数据', 'CHILD_NOT_BOUND');
  }
};

/**
 * 获取家长绑定的所有儿童 ID 列表
 *
 * @param {number} parentId - 家长用户 ID
 * @returns {Promise<number[]>} 儿童 ID 数组
 */
const getParentChildren = async (parentId) => {
  const result = await pool.query(
    'SELECT child_id FROM parent_children WHERE parent_id = $1 ORDER BY child_id',
    [parentId]
  );
  return result.rows.map((row) => row.child_id);
};

/**
 * 聚合某儿童某一天的学习数据
 * 从 question_attempts / task_completions / habit_checkins 三张明细表实时统计
 * 实时聚合：不依赖任何物化表（早年计划的 learning_reports 已随迁移 026 删除），保证数据始终最新
 *
 * @param {number} childId - 儿童 ID
 * @param {string} date    - YYYY-MM-DD 日期
 * @returns {Promise<object>} 当日报告对象
 */
const aggregateDailyData = async (childId, date) => {
  // 1. 答题数据：当天总答题数 + 正确数（attempted_at 已存本地时间，直接按日期比对）
  const attemptResult = await pool.query(
    `SELECT
       COUNT(*)::int AS questions_answered,
       COUNT(*) FILTER (WHERE is_correct = true)::int AS correct_count
     FROM question_attempts
     WHERE child_id = $1
       AND attempted_at::date = $2`,
    [childId, date]
  );

  // 2. 任务完成数据：当天完成任务数 + 获得积分
  const taskResult = await pool.query(
    `SELECT
       COUNT(*)::int AS tasks_completed,
       COALESCE(SUM(points_earned), 0)::int AS task_points
     FROM task_completions
     WHERE child_id = $1
       AND completed_date = $2
       AND status IN ('pending', 'approved')`,
    [childId, date]
  );

  // 3. 习惯打卡数：当天打卡数
  const habitResult = await pool.query(
    `SELECT COUNT(*)::int AS habits_checked
     FROM habit_checkins
     WHERE child_id = $1
       AND checkin_date = $2
       AND status IN ('pending', 'approved')`,
    [childId, date]
  );

  // 4. 今日实际获得积分：积分流水（ledger）当天收入（审核通过的任务/习惯加分等，按来源分组）
  const pointsResult = await pool.query(
    `SELECT source_type, COALESCE(SUM(change_amount), 0)::int AS total
     FROM point_ledger
     WHERE child_id = $1
       AND created_at::date = $2
       AND change_amount > 0
     GROUP BY source_type`,
    [childId, date]
  );
  const pointsBySource = {};
  let pointsEarned = 0;
  for (const row of pointsResult.rows) {
    pointsBySource[row.source_type] = row.total;
    pointsEarned += row.total;
  }

  const questionsAnswered = attemptResult.rows[0].questions_answered || 0;
  const correctCount = attemptResult.rows[0].correct_count || 0;
  const tasksCompleted = taskResult.rows[0].tasks_completed || 0;
  const taskPoints = taskResult.rows[0].task_points || 0;
  const habitsChecked = habitResult.rows[0].habits_checked || 0;

  // 5. 当前总积分（剩余积分）
  const userRes = await pool.query(
    'SELECT points FROM users WHERE id = $1',
    [childId]
  );
  const totalPoints = userRes.rows[0]?.points ?? 0;

  // 估算学习时长：答题数 * 每题分钟数
  const studyMinutes = questionsAnswered * MINUTES_PER_QUESTION;

  return {
    child_id: childId,
    report_date: date,
    study_minutes: studyMinutes,
    questions_answered: questionsAnswered,
    correct_count: correctCount,
    accuracy: questionsAnswered > 0
      ? Number(((correctCount / questionsAnswered) * 100).toFixed(1))
      : 0,
    points_earned: pointsEarned,
    points_by_source: pointsBySource, // 今日积分来源明细（task/habit/answer/other...）
    total_points: totalPoints,        // 当前剩余总积分
    tasks_completed: tasksCompleted,
    habits_checked: habitsChecked,
  };
};

/**
 * GET /api/reports/daily — 每日学习报告
 *
 * query: ?date=YYYY-MM-DD（默认今天）, ?child_id=<int>（家长可指定）
 * 儿童只能看自己的报告
 * 家长可指定 child_id 查看绑定儿童，不指定则返回所有绑定儿童的报告数组
 *
 * 响应:
 *   指定单个儿童 / 儿童自身: { success: true, data: { report: {...} } }
 *   家长不指定 child_id:    { success: true, data: { reports: [...] } }
 */
export const getDailyReport = async (req, res, next) => {
  try {
    const { role, id: userId } = req.user;
    const date = normalizeDate(req.query.date);

    if (role === 'child') {
      // 儿童：只看自己
      const report = await aggregateDailyData(userId, date);
      return res.json({ success: true, data: { report } });
    }

    // 家长视角
    const childIdParam = req.query.child_id;
    if (childIdParam !== undefined) {
      // 指定了 child_id：校验权限后返回单个儿童报告
      const childId = parseInt(childIdParam, 10);
      if (Number.isNaN(childId) || childId <= 0) {
        throw new ValidationError('child_id 必须为正整数', 'INVALID_CHILD_ID');
      }
      await assertParentOwnsChild(userId, childId);
      const report = await aggregateDailyData(childId, date);
      return res.json({ success: true, data: { report } });
    }

    // 未指定 child_id：返回所有绑定儿童的汇总
    const childIds = await getParentChildren(userId);
    if (childIds.length === 0) {
      return res.json({ success: true, data: { reports: [] } });
    }

    const reports = await Promise.all(
      childIds.map((cid) => aggregateDailyData(cid, date))
    );

    return res.json({ success: true, data: { reports } });
  } catch (err) {
    next(err);
  }
};

/**
 * 获取错题统计：按科目分组统计错题总数和已掌握数
 * 统计范围：该儿童的所有错题记录
 *
 * @param {number} childId - 儿童 ID
 * @returns {Promise<Array>} 错题统计数组 [{ subject_id, subject_name, wrong_count, mastered_count }]
 */
const getWrongQuestionStats = async (childId) => {
  const result = await pool.query(
    `SELECT
       s.id AS subject_id,
       s.name AS subject_name,
       COUNT(w.id)::int AS wrong_count,
       COUNT(w.id) FILTER (WHERE w.is_mastered = true)::int AS mastered_count
     FROM wrong_questions w
     JOIN questions q ON q.id = w.question_id
     LEFT JOIN subjects s ON s.id = q.subject_id
     WHERE w.child_id = $1
     GROUP BY s.id, s.name
     ORDER BY wrong_count DESC`,
    [childId]
  );
  return result.rows;
};

/**
 * 获取薄弱知识点：错题最多的前 5 个知识点
 * JOIN topics + subjects 获取知识点与科目名称
 *
 * @param {number} childId - 儿童 ID
 * @returns {Promise<Array>} 薄弱知识点数组 [{ topic_id, topic_name, subject_name, wrong_count, mastered_count }]
 */
const getWeakTopics = async (childId) => {
  const result = await pool.query(
    `SELECT
       t.id AS topic_id,
       t.name AS topic_name,
       s.name AS subject_name,
       COUNT(w.id)::int AS wrong_count,
       COUNT(w.id) FILTER (WHERE w.is_mastered = true)::int AS mastered_count,
       COUNT(w.id) FILTER (WHERE w.is_mastered = false)::int AS unmastered_count
     FROM wrong_questions w
     JOIN questions q ON q.id = w.question_id
     LEFT JOIN topics t ON t.id = q.topic_id
     LEFT JOIN subjects s ON s.id = t.subject_id
     WHERE w.child_id = $1
       AND t.id IS NOT NULL
     GROUP BY t.id, t.name, s.name
     ORDER BY wrong_count DESC, unmastered_count DESC
     LIMIT 5`,
    [childId]
  );
  return result.rows;
};

/**
 * 获取习惯打卡连续天数：每个习惯的连续打卡数
 * 从今天往前推算连续打卡记录
 *
 * @param {number} childId - 儿童 ID
 * @returns {Promise<Array>} 习惯连续天数数组 [{ habit_id, habit_name, streak_days }]
 */
const getHabitStreaks = async (childId) => {
  // 先获取该儿童打卡过的所有习惯
  const habitsResult = await pool.query(
    `SELECT DISTINCT h.id AS habit_id, h.name AS habit_name
     FROM habit_checkins hc
     JOIN habits h ON h.id = hc.habit_id
     WHERE hc.child_id = $1
       AND hc.status = 'approved'
     ORDER BY h.id`,
    [childId]
  );

  const streaks = [];
  for (const habit of habitsResult.rows) {
    // 获取该习惯的所有打卡日期，降序排列
    const checkinsResult = await pool.query(
      `SELECT DISTINCT checkin_date::text
       FROM habit_checkins
       WHERE child_id = $1 AND habit_id = $2 AND status = 'approved'
       ORDER BY checkin_date DESC`,
      [childId, habit.habit_id]
    );

    // 从今天（或最近一天）开始往前推算连续天数
    let streak = 0;
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    for (const row of checkinsResult.rows) {
      const expectedDate = new Date(today);
      expectedDate.setDate(expectedDate.getDate() - streak);
      const checkinDate = new Date(row.checkin_date);
      checkinDate.setHours(0, 0, 0, 0);

      if (checkinDate.getTime() === expectedDate.getTime()) {
        streak += 1;
      } else {
        break;
      }
    }

    streaks.push({
      habit_id: habit.habit_id,
      habit_name: habit.habit_name,
      streak_days: streak,
    });
  }

  return streaks;
};

/**
 * 获取宠物成长状态：当前等级和经验
 *
 * @param {number} childId - 儿童 ID
 * @returns {Promise<object|null>} 宠物状态对象
 */
const getPetStatus = async (childId) => {
  const result = await pool.query(
    `SELECT name, level, exp, hunger, mood
     FROM pets
     WHERE child_id = $1`,
    [childId]
  );
  return result.rows[0] || null;
};

/**
 * 获取本周积分统计（周一起，按来源分组）
 * 来源：task=任务 habit=习惯 answer=答题 shop=商城消费 reward=奖励 food=宠物食物 other=其他
 * @param {number} childId - 儿童 ID
 * @returns {Promise<{by_source: object, total: number}>}
 */
const getPointsSummary = async (childId) => {
  // 本周一（本地日期）
  const now = new Date();
  const day = now.getDay(); // 0=周日
  const diff = day === 0 ? 6 : day - 1;
  const monday = new Date(now);
  monday.setDate(now.getDate() - diff);
  const mondayStr = `${monday.getFullYear()}-${String(monday.getMonth() + 1).padStart(2, '0')}-${String(monday.getDate()).padStart(2, '0')}`;

  const result = await pool.query(
    `SELECT source_type, COALESCE(SUM(change_amount), 0)::int AS total
     FROM point_ledger
     WHERE child_id = $1 AND created_at::date >= $2
     GROUP BY source_type`,
    [childId, mondayStr]
  );
  const bySource = {};
  let total = 0;
  for (const row of result.rows) {
    bySource[row.source_type] = row.total;
    total += row.total;
  }
  return { by_source: bySource, total };
};

/**
 * GET /api/reports/weekly — 每周学习报告
 *
 * query: ?child_id=<int>（家长可指定）
 * 儿童只能看自己的周报
 * 家长可指定 child_id 查看绑定儿童的周报
 *
 * 响应:
 *   { success: true, data: {
 *       daily_reports: [...],        // 近 7 天每天的汇总数据
 *       wrong_question_stats: [...], // 按科目分组的错题统计
 *       weak_topics: [...],          // 薄弱知识点（前 5）
 *       habit_streaks: [...],        // 习惯连续打卡天数
 *       pet_status: {...}            // 宠物成长状态
 *   } }
 */
export const getWeeklyReport = async (req, res, next) => {
  try {
    const { role, id: userId } = req.user;

    // 确定目标儿童 ID
    let childId;
    if (role === 'child') {
      childId = userId;
    } else {
      // 家长视角
      const childIdParam = req.query.child_id;
      if (childIdParam === undefined) {
        throw new ValidationError(
          '家长查看周报时必须指定 child_id',
          'CHILD_ID_REQUIRED'
        );
      }
      childId = parseInt(childIdParam, 10);
      if (Number.isNaN(childId) || childId <= 0) {
        throw new ValidationError('child_id 必须为正整数', 'INVALID_CHILD_ID');
      }
      await assertParentOwnsChild(userId, childId);
    }

    // 计算近 7 天日期列表（含今天，最早日期在前）
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const dailyReports = [];
    const dateList = [];
    for (let i = 6; i >= 0; i -= 1) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      const dateStr = localDateStr(d);
      dateList.push(dateStr);
    }

    // 并发聚合 7 天数据
    const reportPromises = dateList.map((dateStr) =>
      aggregateDailyData(childId, dateStr)
    );
    dailyReports.push(...(await Promise.all(reportPromises)));

    // 并发获取错题统计、薄弱知识点、习惯连续天数、宠物状态、本周积分
    const [wrongQuestionStats, weakTopics, habitStreaks, petStatus, pointsSummary] =
      await Promise.all([
        getWrongQuestionStats(childId),
        getWeakTopics(childId),
        getHabitStreaks(childId),
        getPetStatus(childId),
        getPointsSummary(childId),
      ]);

    return res.json({
      success: true,
      data: {
        daily_reports: dailyReports,
        wrong_question_stats: wrongQuestionStats,
        weak_topics: weakTopics,
        habit_streaks: habitStreaks,
        pet_status: petStatus,
        points_summary: pointsSummary,
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/reports/range — 近 N 天学习报告（区间汇总）
 *
 * query: ?child_id=<int>（家长必填，儿童忽略）、?days=<int>（默认 7，1-60）
 * 响应: { success: true, data: { daily_reports: [...], days } }
 * 用途：小程序家长总览「近 7 天 / 近 30 天」视图（周报接口只固定返回 7 天）
 */
export const getRangeReport = async (req, res, next) => {
  try {
    const { role, id: userId } = req.user;

    // 确定目标儿童 ID（与周报同规则：家长必须指定且须为绑定儿童）
    let childId;
    if (role === 'child') {
      childId = userId;
    } else {
      const childIdParam = req.query.child_id;
      if (childIdParam === undefined) {
        throw new ValidationError(
          '家长查看区间报告时必须指定 child_id',
          'CHILD_ID_REQUIRED'
        );
      }
      childId = parseInt(childIdParam, 10);
      if (Number.isNaN(childId) || childId <= 0) {
        throw new ValidationError('child_id 必须为正整数', 'INVALID_CHILD_ID');
      }
      await assertParentOwnsChild(userId, childId);
    }

    // 天数范围限制 1-60（30 天 × 每天聚合 5 条查询，防止滥用打爆连接池）
    let days = parseInt(req.query.days, 10);
    if (Number.isNaN(days)) days = 7;
    days = Math.min(60, Math.max(1, days));

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const dateList = [];
    for (let i = days - 1; i >= 0; i -= 1) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      dateList.push(localDateStr(d));
    }

    const dailyReports = await Promise.all(
      dateList.map((dateStr) => aggregateDailyData(childId, dateStr))
    );

    return res.json({
      success: true,
      data: { daily_reports: dailyReports, days },
    });
  } catch (err) {
    next(err);
  }
};

// ---------- 学习设置（每日学习时长上限 / 每日答题目标） ----------
// 存 child_settings 表；家长可读写自己绑定的孩子，孩子只能读自己的。

/**
 * 读取儿童学习设置
 * 儿童：读自己的；家长：必须带 child_id，且需存在绑定关系
 */
const getSettings = async (req, res, next) => {
  try {
    const { role, id: userId } = req.user;
    let childId = userId;

    if (role !== 'child') {
      const childIdParam = req.query.child_id;
      if (childIdParam === undefined) {
        throw new ValidationError('家长必须指定 child_id', 'CHILD_ID_REQUIRED');
      }
      childId = parseInt(childIdParam, 10);
      if (Number.isNaN(childId) || childId <= 0) {
        throw new ValidationError('child_id 必须为正整数', 'INVALID_CHILD_ID');
      }
      await assertParentOwnsChild(userId, childId);
    }

    const result = await pool.query(
      'SELECT study_time_limit, daily_goal, updated_at FROM child_settings WHERE child_id = $1',
      [childId]
    );
    const row = result.rows[0] || {};

    return res.json({
      success: true,
      data: {
        settings: {
          child_id: childId,
          study_time_limit: row.study_time_limit ?? null,
          daily_goal: row.daily_goal ?? null,
          updated_at: row.updated_at ?? null,
        },
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * 保存儿童学习设置（仅家长，由路由层的 requireParent 保证）
 * 只更新请求体里出现的字段；字段传 null 表示清空该项。
 */
const updateSettings = async (req, res, next) => {
  try {
    const { id: parentId } = req.user;
    const body = req.body || {};
    const childId = parseInt(body.child_id, 10);
    if (Number.isNaN(childId) || childId <= 0) {
      throw new ValidationError('child_id 必须为正整数', 'INVALID_CHILD_ID');
    }
    await assertParentOwnsChild(parentId, childId);

    const hasLimit = body.study_time_limit !== undefined;
    const hasGoal = body.daily_goal !== undefined;
    if (!hasLimit && !hasGoal) {
      throw new ValidationError('至少需要提供 study_time_limit 或 daily_goal', 'NOTHING_TO_UPDATE');
    }

    // null / 空串 = 清空；否则必须是范围内的整数
    const normalize = (value, name, max) => {
      if (value === null || value === '') return null;
      const n = Number(value);
      if (!Number.isInteger(n) || n < 1 || n > max) {
        throw new ValidationError(`${name} 必须是 1-${max} 的整数，或传 null 清空`, 'INVALID_SETTING');
      }
      return n;
    };
    const limit = hasLimit ? normalize(body.study_time_limit, 'study_time_limit', 600) : null;
    const goal = hasGoal ? normalize(body.daily_goal, 'daily_goal', 500) : null;

    const result = await pool.query(
      `INSERT INTO child_settings (child_id, study_time_limit, daily_goal)
       VALUES ($1, $2, $3)
       ON CONFLICT (child_id) DO UPDATE
         SET study_time_limit = CASE WHEN $4 THEN EXCLUDED.study_time_limit ELSE child_settings.study_time_limit END,
             daily_goal = CASE WHEN $5 THEN EXCLUDED.daily_goal ELSE child_settings.daily_goal END,
             updated_at = NOW()
       RETURNING study_time_limit, daily_goal`,
      [childId, limit, goal, hasLimit, hasGoal]
    );
    const row = result.rows[0];

    return res.json({
      success: true,
      data: {
        settings: {
          child_id: childId,
          study_time_limit: row.study_time_limit ?? null,
          daily_goal: row.daily_goal ?? null,
        },
      },
    });
  } catch (err) {
    next(err);
  }
};

export default {
  getDailyReport,
  getWeeklyReport,
  getRangeReport,
  getSettings,
  updateSettings,
};

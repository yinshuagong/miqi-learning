// 每日签到控制器
// 孩子每天签到一次，连续签到按 7 天循环递增奖励，并给宠物加经验。

import { pool } from '../config/database.js';
import { awardPoints } from '../services/pointService.js';
import { unlockBadges } from '../services/badgeService.js';
import { addExpByChildId } from '../services/petService.js';
import { formatBusinessDate } from '../utils/businessDate.js';
import { ValidationError } from '../middleware/errorHandler.js';
import {
  DAILY_CHECKIN_REWARDS,
  DAILY_CHECKIN_PET_EXP,
  computeStreak,
  nextStreakFrom,
  cycleDayOf,
  rewardForCycleDay,
} from '../services/checkinService.js';

/** 日期字段统一转 YYYY-MM-DD 字符串 */
const formatDateStr = (date) => {
  if (typeof date === 'string') return date.slice(0, 10);
  return formatBusinessDate(date);
};

/** 查询某孩子的全部签到日期（按日期倒序） */
const loadCheckinDates = async (conn, childId) => {
  const result = await conn.query(
    `SELECT checkin_date FROM daily_checkins
     WHERE child_id = $1
     ORDER BY checkin_date DESC`,
    [childId]
  );
  return result.rows.map((row) => formatDateStr(row.checkin_date));
};

/**
 * GET /api/checkin/status
 * 返回今日签到状态、连续天数、下一次签到奖励、本月签到日历。
 */
export const getCheckinStatus = async (req, res, next) => {
  try {
    const childId = req.user.id;
    const today = formatBusinessDate();

    const dates = await loadCheckinDates(pool, childId);
    const checkedToday = dates.includes(today);
    const currentStreak = computeStreak(dates, today);
    const nextStreak = nextStreakFrom(dates, today);
    const nextCycleDay = cycleDayOf(nextStreak);

    const yearMonth = today.slice(0, 7);
    const monthDates = dates.filter((date) => date.startsWith(yearMonth));

    return res.json({
      success: true,
      data: {
        today,
        checked_in_today: checkedToday,
        current_streak: currentStreak,
        next_reward_day: nextCycleDay,
        next_reward_points: rewardForCycleDay(nextCycleDay),
        rewards: DAILY_CHECKIN_REWARDS,
        pet_exp: DAILY_CHECKIN_PET_EXP,
        total_checkins: dates.length,
        month: {
          year_month: yearMonth,
          dates: monthDates,
        },
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/checkin
 * 今日签到：发积分 + 宠物经验，同一天重复签到返回 400。
 */
export const doCheckin = async (req, res, next) => {
  const client = await pool.connect();

  try {
    const childId = req.user.id;
    const today = formatBusinessDate();

    await client.query('BEGIN');

    // 锁定用户行，串行化同一孩子的并发签到请求
    const userRes = await client.query(
      `SELECT id FROM users WHERE id = $1 AND role = 'child' FOR UPDATE`,
      [childId]
    );
    if (userRes.rows.length === 0) {
      throw new ValidationError('儿童账号不存在', 'CHILD_NOT_FOUND');
    }

    // 防重复：同一天已有记录直接拒绝
    const existing = await client.query(
      'SELECT id FROM daily_checkins WHERE child_id = $1 AND checkin_date = $2',
      [childId, today]
    );
    if (existing.rows.length > 0) {
      throw new ValidationError('今天已经签到过了，明天再来吧', 'CHECKIN_ALREADY_DONE');
    }

    // 连续天数：排除今天后按昨天往前数，再 +1；断签则从第 1 天重新开始
    const previousRes = await client.query(
      `SELECT checkin_date FROM daily_checkins
       WHERE child_id = $1 AND checkin_date < $2
       ORDER BY checkin_date DESC`,
      [childId, today]
    );
    const previousDates = previousRes.rows.map((row) => formatDateStr(row.checkin_date));
    const streak = nextStreakFrom(previousDates, today);
    const cycleDay = cycleDayOf(streak);
    const points = rewardForCycleDay(cycleDay);

    await client.query(
      `INSERT INTO daily_checkins (child_id, checkin_date, streak_day, points_earned, pet_exp_earned)
       VALUES ($1, $2, $3, $4, $5)`,
      [childId, today, cycleDay, points, DAILY_CHECKIN_PET_EXP]
    );

    let totalPoints = await awardPoints(
      childId,
      points,
      `每日签到（连续 ${streak} 天，第 ${cycleDay}/7 天）`,
      client,
      'daily_checkin'
    );

    const pet = await addExpByChildId(childId, DAILY_CHECKIN_PET_EXP, client);

    // 签到同时给宠物加经验，升级达标可解锁「宠物等级」类徽章
    const badges = await unlockBadges(client, childId, [{ type: 'pet_level' }]);
    if (badges.total !== null) totalPoints = badges.total;
    const badgeNames = (badges.new_badges || []).map((b) => b.name);
    const badgeText = badgeNames.length > 0 ? `，解锁徽章「${badgeNames.join('」「')}」` : '';
    const pointsEarned = points + badges.points_earned;

    await client.query('COMMIT');

    return res.json({
      success: true,
      data: {
        message: `签到成功，连续 ${streak} 天，获得 ${pointsEarned} 积分${badgeText}`,
        date: today,
        streak,
        cycle_day: cycleDay,
        points_earned: pointsEarned,
        badge_points_earned: badges.points_earned,
        new_badges: badges.new_badges,
        total_points: totalPoints,
        pet_exp_earned: pet?.gained ?? 0,
        pet_level: pet?.level ?? null,
        next_reward_day: cycleDayOf(streak + 1),
        next_reward_points: rewardForCycleDay(streak + 1),
      },
    });
  } catch (err) {
    await client.query('ROLLBACK');
    // 唯一约束兜底：并发下两个请求都通过了前置检查时，后到的转成业务错误
    if (err && err.code === '23505') {
      return next(new ValidationError('今天已经签到过了，明天再来吧', 'CHECKIN_ALREADY_DONE'));
    }
    next(err);
  } finally {
    client.release();
  }
};

export default { getCheckinStatus, doCheckin };

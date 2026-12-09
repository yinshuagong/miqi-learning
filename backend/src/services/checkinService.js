// 每日签到领域逻辑
// 奖励表与连续天数算法独立成纯函数，便于单元测试，不依赖数据库。

/** 7 天循环的签到奖励（第 1-7 天） */
export const DAILY_CHECKIN_REWARDS = [5, 10, 15, 20, 25, 30, 40];

/** 每次签到固定发放的宠物经验 */
export const DAILY_CHECKIN_PET_EXP = 5;

/** 把 YYYY-MM-DD 按天数偏移，返回新的 YYYY-MM-DD（用 UTC 运算避免时区错位） */
export const shiftDate = (dateStr, offsetDays) => {
  const base = new Date(`${dateStr}T00:00:00Z`);
  return new Date(base.getTime() + offsetDays * 86400000).toISOString().slice(0, 10);
};

/**
 * 计算截至今天的连续签到天数
 *
 * 今天已签到 → 从今天往前数；今天未签到但昨天签了 → 从昨天往前数；
 * 今天和昨天都没签到 → 连续已断，返回 0。
 *
 * @param {string[]} dates - 已签到日期（YYYY-MM-DD，顺序不限）
 * @param {string} today - 业务日期（YYYY-MM-DD）
 * @returns {number}
 */
export const computeStreak = (dates = [], today) => {
  const set = new Set(Array.isArray(dates) ? dates.map((d) => String(d).slice(0, 10)) : []);
  let cursor = today;
  if (!set.has(cursor)) {
    cursor = shiftDate(today, -1);
    if (!set.has(cursor)) return 0;
  }

  let streak = 0;
  while (set.has(cursor)) {
    streak += 1;
    cursor = shiftDate(cursor, -1);
  }
  return streak;
};

/** 下一次签到后应有的连续天数（断签从 1 重新开始） */
export const nextStreakFrom = (dates = [], today) => {
  const streak = computeStreak(dates, today);
  return streak > 0 ? streak + 1 : 1;
};

/** 连续天数在 7 天循环中的位置（第几天，1-7） */
export const cycleDayOf = (streak) => ((Math.max(1, Math.floor(streak || 1)) - 1) % 7) + 1;

/** 取 7 天循环中某一天的奖励积分 */
export const rewardForCycleDay = (cycleDay) => DAILY_CHECKIN_REWARDS[cycleDayOf(cycleDay) - 1];

export default {
  DAILY_CHECKIN_REWARDS,
  DAILY_CHECKIN_PET_EXP,
  shiftDate,
  computeStreak,
  nextStreakFrom,
  cycleDayOf,
  rewardForCycleDay,
};

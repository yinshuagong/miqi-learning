/**
 * 功能缺口补全的单元测试（不依赖真实 PostgreSQL）
 *
 * 覆盖：
 *   1. 每日签到的奖励循环与连续天数算法
 *   2. 签到状态接口的返回结构
 *   3. 错题统计接口的聚合结果与权限校验
 *   4. 自助重置密码的身份校验
 *
 * 运行：node backend/test/featureGaps.test.mjs
 */

import assert from 'node:assert/strict';
import { pool } from '../src/config/database.js';
import { formatBusinessDate } from '../src/utils/businessDate.js';
import {
  DAILY_CHECKIN_REWARDS,
  computeStreak,
  nextStreakFrom,
  cycleDayOf,
  rewardForCycleDay,
  shiftDate,
} from '../src/services/checkinService.js';
import { getCheckinStatus } from '../src/controllers/checkinController.js';
import { getWrongQuestionStats } from '../src/controllers/wrongQuestionController.js';
import { resetPassword } from '../src/controllers/authController.js';

const results = [];
const check = (name, fn) => {
  try {
    fn();
    results.push(`PASS ${name}`);
  } catch (err) {
    results.push(`FAIL ${name}\n     ${err.message}`);
  }
};

/** 用假 handler 替换 pool.query，执行完自动还原 */
async function withPoolQuery(handler, fn) {
  const original = pool.query;
  pool.query = async (sql, params = []) => handler(String(sql), params);
  try {
    return await fn();
  } finally {
    pool.query = original;
  }
}

/** 跑一次控制器，收集 payload / 错误 */
async function callController(handler, req) {
  const payloads = [];
  const errors = [];
  await handler(
    req,
    { json: (payload) => payloads.push(payload), status() { return this; } },
    (err) => errors.push(err)
  );
  return { payload: payloads[0], errors };
}

const TODAY = formatBusinessDate();
const pastDates = (n) => Array.from({ length: n }, (_, i) => shiftDate(TODAY, -i));

// ---------- 1. 签到奖励与连续天数算法 ----------
{
  check('奖励表为 5/10/15/20/25/30/40', () => {
    assert.deepEqual(DAILY_CHECKIN_REWARDS, [5, 10, 15, 20, 25, 30, 40]);
  });
  check('连续天数在 7 天循环中正确回绕', () => {
    assert.equal(cycleDayOf(1), 1);
    assert.equal(cycleDayOf(7), 7);
    assert.equal(cycleDayOf(8), 1);
    assert.equal(cycleDayOf(14), 7);
    assert.equal(cycleDayOf(15), 1);
  });
  check('第 1-7 天奖励递增，第 8 天回到 5 分', () => {
    assert.equal(rewardForCycleDay(1), 5);
    assert.equal(rewardForCycleDay(7), 40);
    assert.equal(rewardForCycleDay(8), 5);
  });
  check('今天已签到：连续天数含今天', () => {
    assert.equal(computeStreak(pastDates(3), TODAY), 3);
  });
  check('今天未签到但昨天签了：连续天数从昨天算', () => {
    assert.equal(computeStreak(pastDates(2), TODAY), 2);
  });
  check('断签一天：连续天数归零', () => {
    const dates = [shiftDate(TODAY, -2), shiftDate(TODAY, -3)];
    assert.equal(computeStreak(dates, TODAY), 0);
  });
  check('断签后下一次签到从第 1 天重新开始', () => {
    assert.equal(nextStreakFrom([shiftDate(TODAY, -2)], TODAY), 1);
    assert.equal(nextStreakFrom(pastDates(2), TODAY), 3);
  });
  check('日期偏移跨月正确', () => {
    assert.equal(shiftDate('2026-03-01', -1), '2026-02-28');
    assert.equal(shiftDate('2026-12-31', 1), '2027-01-01');
  });
}

// ---------- 2. 签到状态接口 ----------
{
  const dates = pastDates(3);
  const { payload, errors } = await withPoolQuery(
    (sql) => (/FROM daily_checkins/i.test(sql)
      ? { rows: dates.map((d) => ({ checkin_date: d })) }
      : { rows: [] }),
    () => callController(getCheckinStatus, { user: { id: 2, role: 'child' } })
  );
  check('签到状态：连续 3 天且今日已签', () => {
    assert.equal(errors.length, 0, errors[0]?.message);
    assert.equal(payload.data.checked_in_today, true);
    assert.equal(payload.data.current_streak, 3);
    assert.equal(payload.data.next_reward_day, 4);
    assert.equal(payload.data.next_reward_points, 20);
    assert.equal(payload.data.total_checkins, 3);
    assert.equal(payload.data.month.dates.length, 3);
  });
}

{
  // 连续 7 天：下一次回到循环第 1 天
  const dates = pastDates(7);
  const { payload } = await withPoolQuery(
    () => ({ rows: dates.map((d) => ({ checkin_date: d })) }),
    () => callController(getCheckinStatus, { user: { id: 2, role: 'child' } })
  );
  check('签到状态：连续 7 天后回到第 1 天奖励', () => {
    assert.equal(payload.data.current_streak, 7);
    assert.equal(payload.data.next_reward_day, 1);
    assert.equal(payload.data.next_reward_points, 5);
  });
}

// ---------- 3. 错题统计 ----------
{
  const { payload, errors } = await withPoolQuery(
    (sql) => {
      if (/GROUP BY q\.subject_id/i.test(sql)) {
        return {
          rows: [
            { subject_id: 1, subject_name: '数学', subject_icon: '🔢', total: 2, mastered: 1, unmastered: 1 },
            { subject_id: 2, subject_name: '语文', subject_icon: '📖', total: 1, mastered: 0, unmastered: 1 },
          ],
        };
      }
      return { rows: [{ total: 3, mastered: 1, unmastered: 2, due: 1 }] };
    },
    () => callController(getWrongQuestionStats, { user: { id: 2, role: 'child' }, query: {} })
  );
  check('错题统计：儿童看自己并返回总体数字', () => {
    assert.equal(errors.length, 0, errors[0]?.message);
    assert.deepEqual(payload.data.stats, {
      total: 3, mastered: 1, unmastered: 2, due: 1, mastery_rate: 33,
    });
  });
  check('错题统计：科目分布含占比', () => {
    assert.equal(payload.data.subjects.length, 2);
    assert.equal(payload.data.subjects[0].name, '数学');
    assert.equal(payload.data.subjects[0].percent, 67);
    assert.equal(payload.data.subjects[1].percent, 33);
  });
}

{
  const { errors } = await withPoolQuery(
    () => ({ rows: [] }),
    () => callController(getWrongQuestionStats, {
      user: { id: 1, role: 'parent' },
      query: { child_id: '9' },
    })
  );
  check('错题统计：家长查未绑定孩子被拒绝', () => {
    assert.equal(errors.length, 1);
    assert.equal(errors[0].code, 'CHILD_NOT_BOUND');
  });
}

// ---------- 4. 自助重置密码 ----------
{
  const updates = [];
  const { payload, errors } = await withPoolQuery(
    (sql, params) => {
      if (/FROM users WHERE username/i.test(sql)) {
        return { rows: [{ id: 1, role: 'parent', nickname: '爸爸', is_active: true }] };
      }
      if (/FROM parent_children pc/i.test(sql)) {
        return { rows: [{ '?column?': 1 }] };
      }
      if (/UPDATE users SET password_hash/i.test(sql)) {
        updates.push(params);
        return { rows: [] };
      }
      return { rows: [] };
    },
    () => callController(resetPassword, {
      body: { username: 'mom', child_nickname: '米奇同学', new_password: 'newpass123' },
    })
  );
  check('重置密码：家长用绑定孩子昵称校验通过', () => {
    assert.equal(errors.length, 0, errors[0]?.message);
    assert.equal(payload.data.message, '密码已重置，请用新密码登录');
    assert.equal(updates.length, 1);
    assert.equal(updates[0][1], 1);
  });
}

{
  const { errors } = await withPoolQuery(
    (sql) => {
      if (/FROM users WHERE username/i.test(sql)) {
        return { rows: [{ id: 1, role: 'parent', nickname: '爸爸', is_active: true }] };
      }
      return { rows: [] };
    },
    () => callController(resetPassword, {
      body: { username: 'mom', child_nickname: '错误昵称', new_password: 'newpass123' },
    })
  );
  check('重置密码：昵称不匹配时拒绝', () => {
    assert.equal(errors.length, 1);
    assert.equal(errors[0].code, 'RESET_VERIFY_FAILED');
  });
}

{
  const { payload, errors } = await withPoolQuery(
    (sql) => {
      if (/FROM users WHERE username/i.test(sql)) {
        return { rows: [{ id: 2, role: 'child', nickname: '米奇同学', is_active: true }] };
      }
      return { rows: [] };
    },
    () => callController(resetPassword, {
      body: { username: 'miqi', child_nickname: '米奇同学', new_password: 'newpass123' },
    })
  );
  check('重置密码：孩子用本人昵称校验通过', () => {
    assert.equal(errors.length, 0, errors[0]?.message);
    assert.equal(payload.success, true);
  });
}

console.log(results.join('\n'));
const failed = results.filter((line) => line.startsWith('FAIL')).length;
console.log(`\n${results.length - failed}/${results.length} 通过`);
process.exit(failed === 0 ? 0 : 1);

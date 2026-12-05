import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';
import test from 'node:test';

const backendRequire = createRequire(new URL('../backend/package.json', import.meta.url));
backendRequire('dotenv').config({ path: new URL('../backend/.env', import.meta.url) });
const { default: app } = await import('../backend/src/app.js');
const { pool } = await import('../backend/src/config/database.js');
import { formatBusinessDate } from '../backend/src/utils/businessDate.js';

const secret = process.env.JWT_SECRET || 'child-cancel-db-test-secret';
process.env.JWT_SECRET = secret;

const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
const token = (user) => {
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const payload = encode({ ...user, exp: Math.floor(Date.now() / 1000) + 300 });
  const body = `${header}.${payload}`;
  const signature = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${signature}`;
};

const request = async (base, method, path, user, body) => {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token(user)}`,
      'Content-Type': 'application/json',
      Connection: 'close',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = await response.json();
  return { status: response.status, body: payload };
};

const one = async (sql, params = []) => {
  const result = await pool.query(sql, params);
  return result.rows[0];
};

const count = async (sql, params = []) => Number((await one(sql, params)).count);

test('真实 PostgreSQL 儿童撤销、权限、并发、额度、提醒与徽章链路', {
  skip: process.env.CHILD_CANCEL_DB_TEST !== 'true',
  timeout: 120000,
}, async () => {
  const previousReminderEnabled = process.env.REMINDER_ENABLED;
  process.env.REMINDER_ENABLED = 'true';
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const suffix = `${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
  const usernames = {
    parent: `cancel_parent_${suffix}`,
    coParent: `cancel_co_parent_${suffix}`,
    child: `cancel_child_${suffix}`,
    otherChild: `cancel_other_child_${suffix}`,
  };
  const userIds = {};
  const recordIds = [];
  const today = formatBusinessDate();

  try {
    for (const [key, username] of Object.entries(usernames)) {
      const role = key === 'parent' || key === 'coParent' ? 'parent' : 'child';
      const row = await one(
        'INSERT INTO users (username,password_hash,role,nickname,points) VALUES ($1,$2,$3,$4,0) RETURNING id',
        [username, 'unused', role, `撤销测试${key}`]
      );
      userIds[key] = row.id;
    }
    const parent = { id: userIds.parent, username: usernames.parent, nickname: '撤销测试家长', role: 'parent' };
    const coParent = { id: userIds.coParent, username: usernames.coParent, nickname: '撤销测试共管家长', role: 'parent' };
    const child = { id: userIds.child, username: usernames.child, nickname: '撤销测试孩子', role: 'child' };
    const otherChild = { id: userIds.otherChild, username: usernames.otherChild, nickname: '撤销测试其他孩子', role: 'child' };
    await pool.query(
      'INSERT INTO parent_children (parent_id,child_id) VALUES ($1,$2),($3,$2)',
      [userIds.parent, userIds.child, userIds.coParent]
    );

    const task = await one(
      "INSERT INTO tasks (parent_id,title,points,repeat_type,daily_limit) VALUES ($1,'撤销测试任务',7,'daily',1) RETURNING id",
      [userIds.parent]
    );
    const habit = await one(
      "INSERT INTO habits (parent_id,name,category,points,daily_limit) VALUES ($1,'撤销测试习惯','life',11,2) RETURNING id",
      [userIds.parent]
    );
    const badge = await one(
      "INSERT INTO badges (parent_id,name,description,icon,requirement_type,requirement_value,points_reward) VALUES ($1,'撤销测试徽章','','🏅','habit_streak',1,13) RETURNING id",
      [userIds.parent]
    );
    const reviewRule = await one(
      "INSERT INTO reminder_rules (parent_id,child_id,kind,title,delay_minutes,quiet_start,quiet_end) VALUES ($1,$2,'review','审核测试',0,'00:00','00:01') RETURNING id",
      [userIds.parent, userIds.child]
    );
    const taskRule = await one(
      "INSERT INTO reminder_rules (parent_id,child_id,kind,source_id,title,quiet_start,quiet_end) VALUES ($1,$2,'task',$3,'任务测试','00:00','00:01') RETURNING id",
      [userIds.parent, userIds.child, task.id]
    );
    const habitRule = await one(
      "INSERT INTO reminder_rules (parent_id,child_id,kind,source_id,title,quiet_start,quiet_end) VALUES ($1,$2,'habit',$3,'习惯测试','00:00','00:01') RETURNING id",
      [userIds.parent, userIds.child, habit.id]
    );
    const taskDaily = await one(
      `INSERT INTO reminder_instances
       (rule_id,parent_id,child_id,kind,source_id,business_date,scheduled_at,status,message,dedupe_key)
       VALUES ($1,$2,$3,'task',$4,$5::date,NOW(),'pending','任务日常提醒',$6) RETURNING id`,
      [taskRule.id, userIds.parent, userIds.child, task.id, today, `cancel-test:task:${suffix}`]
    );
    const habitDaily = await one(
      `INSERT INTO reminder_instances
       (rule_id,parent_id,child_id,kind,source_id,business_date,scheduled_at,status,message,dedupe_key)
       VALUES ($1,$2,$3,'habit',$4,$5::date,NOW(),'pending','习惯日常提醒',$6) RETURNING id`,
      [habitRule.id, userIds.parent, userIds.child, habit.id, today, `cancel-test:habit:${suffix}`]
    );

    const firstTask = await request(base, 'POST', `/api/tasks/${task.id}/complete`, child, {});
    assert.equal(firstTask.status, 200);
    const firstTaskId = firstTask.body.data.record_id;
    recordIds.push(firstTaskId);
    assert.equal((await one('SELECT status,points_earned FROM task_completions WHERE id=$1', [firstTaskId])).status, 'pending');
    assert.equal(await count('SELECT COUNT(*)::int AS count FROM point_ledger WHERE child_id=$1', [userIds.child]), 0);
    assert.equal((await one('SELECT status FROM reminder_instances WHERE id=$1', [taskDaily.id])).status, 'cancelled');
    assert.equal(await count("SELECT COUNT(*)::int AS count FROM reminder_instances WHERE rule_id=$1 AND kind='review' AND source_id=$2 AND status='pending'", [reviewRule.id, firstTaskId]), 1);

    const childTasks = await request(base, 'GET', `/api/tasks?date=${today}`, child);
    assert.equal(childTasks.status, 200);
    assert.equal(childTasks.body.data.find((item) => item.id === task.id).pending_records[0].id, firstTaskId);

    const parentCancel = await request(base, 'POST', `/api/reviews/task/${firstTaskId}/cancel`, parent, {});
    assert.equal(parentCancel.status, 403);
    const otherChildCancel = await request(base, 'POST', `/api/reviews/task/${firstTaskId}/cancel`, otherChild, {});
    assert.equal(otherChildCancel.status, 404);
    assert.equal((await one('SELECT status FROM task_completions WHERE id=$1', [firstTaskId])).status, 'pending');

    const cancelled = await request(base, 'POST', `/api/reviews/task/${firstTaskId}/cancel`, child, {});
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.data.status, 'cancelled');
    assert.equal((await one('SELECT status FROM reminder_instances WHERE id=$1', [taskDaily.id])).status, 'pending');
    assert.equal(await count("SELECT COUNT(*)::int AS count FROM reminder_instances WHERE rule_id=$1 AND source_id=$2 AND status='cancelled'", [reviewRule.id, firstTaskId]), 1);
    assert.equal(await count("SELECT COUNT(*)::int AS count FROM notifications WHERE child_id=$1 AND related_id=$2 AND content LIKE '%已撤销待审核%'", [userIds.child, firstTaskId]), 3);

    const repeatedCancel = await request(base, 'POST', `/api/reviews/task/${firstTaskId}/cancel`, child, {});
    assert.equal(repeatedCancel.status, 200);
    assert.equal(repeatedCancel.body.data.already_cancelled, true);
    assert.equal(await count("SELECT COUNT(*)::int AS count FROM audit_logs WHERE actor_id=$1 AND action='cancel' AND target_type='review_task' AND target_id=$2", [userIds.child, firstTaskId]), 1);

    const secondTask = await request(base, 'POST', `/api/tasks/${task.id}/complete`, child, {});
    assert.equal(secondTask.status, 200);
    const raceTaskId = secondTask.body.data.record_id;
    recordIds.push(raceTaskId);
    const race = await Promise.allSettled([
      request(base, 'POST', `/api/reviews/task/${raceTaskId}/cancel`, child, {}),
      request(base, 'POST', `/api/reviews/task/${raceTaskId}/approve`, coParent, {}),
    ]);
    assert.equal(race.filter((result) => result.status === 'fulfilled' && result.value.status === 200).length, 1);
    const raceStatus = (await one('SELECT status FROM task_completions WHERE id=$1', [raceTaskId])).status;
    assert.ok(['cancelled', 'approved'].includes(raceStatus));

    let approvedTaskId = raceTaskId;
    if (raceStatus !== 'approved') {
      const thirdTask = await request(base, 'POST', `/api/tasks/${task.id}/complete`, child, {});
      assert.equal(thirdTask.status, 200);
      approvedTaskId = thirdTask.body.data.record_id;
      recordIds.push(approvedTaskId);
      const approved = await request(base, 'POST', `/api/reviews/task/${approvedTaskId}/approve`, parent, {});
      assert.equal(approved.status, 200);
    }
    const approvedBefore = await one('SELECT status,points_earned FROM task_completions WHERE id=$1', [approvedTaskId]);
    const pointsBeforeApprovedCancel = (await one('SELECT points FROM users WHERE id=$1', [userIds.child])).points;
    const approvedCancel = await request(base, 'POST', `/api/reviews/task/${approvedTaskId}/cancel`, child, {});
    assert.equal(approvedCancel.status, 409);
    assert.equal(approvedCancel.body.error.code, 'SUBMISSION_ALREADY_PROCESSED');
    assert.equal((await one('SELECT status FROM task_completions WHERE id=$1', [approvedTaskId])).status, 'approved');
    assert.equal((await one('SELECT points FROM users WHERE id=$1', [userIds.child])).points, pointsBeforeApprovedCancel);
    assert.equal(approvedBefore.points_earned, 7);
    assert.equal(await count("SELECT COUNT(*)::int AS count FROM reminder_instances WHERE rule_id=$1 AND kind='review_result' AND source_id=$2 AND review_status='approved' AND status='pending'", [reviewRule.id, approvedTaskId]), 1);

    const firstHabit = await request(base, 'POST', `/api/habits/${habit.id}/checkin`, child, {});
    assert.equal(firstHabit.status, 200);
    const firstHabitId = firstHabit.body.data.record_id;
    recordIds.push(firstHabitId);
    assert.equal((await one('SELECT status FROM reminder_instances WHERE id=$1', [habitDaily.id])).status, 'pending');
    assert.equal(await count('SELECT COUNT(*)::int AS count FROM user_badges WHERE child_id=$1 AND badge_id=$2', [userIds.child, badge.id]), 0);
    const pointsBeforeHabitCancel = (await one('SELECT points FROM users WHERE id=$1', [userIds.child])).points;
    const habitCancelled = await request(base, 'POST', `/api/reviews/habit/${firstHabitId}/cancel`, child, {});
    assert.equal(habitCancelled.status, 200);
    assert.equal(habitCancelled.body.data.status, 'cancelled');
    assert.equal((await one('SELECT status FROM reminder_instances WHERE id=$1', [habitDaily.id])).status, 'pending');
    assert.equal((await one('SELECT points FROM users WHERE id=$1', [userIds.child])).points, pointsBeforeHabitCancel);

    const habitSecond = await request(base, 'POST', `/api/habits/${habit.id}/checkin`, child, {});
    const habitThird = await request(base, 'POST', `/api/habits/${habit.id}/checkin`, child, {});
    assert.equal(habitSecond.status, 200);
    assert.equal(habitThird.status, 200);
    const habitSecondId = habitSecond.body.data.record_id;
    const habitThirdId = habitThird.body.data.record_id;
    recordIds.push(habitSecondId, habitThirdId);
    const childHabits = await request(base, 'GET', '/api/habits', child);
    assert.equal(childHabits.body.data.habits.find((item) => item.id === habit.id).pending_records.length, 2);

    const pointsBeforeBadge = (await one('SELECT points FROM users WHERE id=$1', [userIds.child])).points;
    const approveFirstHabit = await request(base, 'POST', `/api/reviews/habit/${habitSecondId}/approve`, parent, {});
    assert.equal(approveFirstHabit.status, 200);
    assert.deepEqual(approveFirstHabit.body.data.new_badges.map((item) => item.id), [badge.id]);
    assert.equal(approveFirstHabit.body.data.badge_points_earned, 13);
    assert.equal((await one('SELECT points FROM users WHERE id=$1', [userIds.child])).points, pointsBeforeBadge + 11 + 13);
    assert.equal((await one('SELECT status,points_earned FROM habit_checkins WHERE id=$1', [habitSecondId])).points_earned, 11);
    assert.equal((await one('SELECT status FROM reminder_instances WHERE id=$1', [habitDaily.id])).status, 'pending');
    assert.equal(await count("SELECT COUNT(*)::int AS count FROM reminder_instances WHERE rule_id=$1 AND kind='review_result' AND source_id=$2 AND review_status='approved' AND status='pending'", [reviewRule.id, habitSecondId]), 1);

    const approveSecondHabit = await request(base, 'POST', `/api/reviews/habit/${habitThirdId}/approve`, coParent, {});
    assert.equal(approveSecondHabit.status, 200);
    assert.deepEqual(approveSecondHabit.body.data.new_badges, []);
    assert.equal(approveSecondHabit.body.data.badge_points_earned, 0);
    assert.equal((await one('SELECT points FROM users WHERE id=$1', [userIds.child])).points, pointsBeforeBadge + 22 + 13);
    assert.equal((await one('SELECT status FROM reminder_instances WHERE id=$1', [habitDaily.id])).status, 'pending');
    assert.equal(await count('SELECT COUNT(*)::int AS count FROM user_badges WHERE child_id=$1 AND badge_id=$2', [userIds.child, badge.id]), 1);
    assert.equal(await count("SELECT COUNT(*)::int AS count FROM point_ledger WHERE child_id=$1 AND source_type='badge'", [userIds.child]), 1);

    assert.equal(await count("SELECT COUNT(*)::int AS count FROM reminder_instances WHERE rule_id=$1 AND kind='review_result' AND source_id=$2 AND status='pending'", [reviewRule.id, habitThirdId]), 1);

    const reverted = await request(base, 'POST', `/api/reviews/habit/${habitThirdId}/revert`, parent, {});
    assert.equal(reverted.status, 200);
    assert.equal(reverted.body.data.points_reverted, 11);
    assert.equal((await one('SELECT points FROM users WHERE id=$1', [userIds.child])).points, pointsBeforeBadge + 11 + 13);
    assert.equal((await one('SELECT status FROM reminder_instances WHERE id=$1', [habitDaily.id])).status, 'pending');
    assert.equal(await count('SELECT COUNT(*)::int AS count FROM user_badges WHERE child_id=$1 AND badge_id=$2', [userIds.child, badge.id]), 1);
    assert.equal(await count("SELECT COUNT(*)::int AS count FROM reminder_instances WHERE rule_id=$1 AND kind='review_result' AND source_id=$2 AND status='cancelled'", [reviewRule.id, habitThirdId]), 1);
    assert.equal(await count("SELECT COUNT(*)::int AS count FROM reminder_instances WHERE rule_id=$1 AND kind='review' AND source_id=$2 AND status='pending'", [reviewRule.id, habitThirdId]), 1);
    const cancelReverted = await request(base, 'POST', `/api/reviews/habit/${habitThirdId}/cancel`, child, {});
    assert.equal(cancelReverted.status, 200);
    assert.equal((await one('SELECT status FROM habit_checkins WHERE id=$1', [habitThirdId])).status, 'cancelled');
    assert.equal((await one('SELECT status FROM reminder_instances WHERE id=$1', [habitDaily.id])).status, 'pending');

    const rejectedHabit = await request(base, 'POST', `/api/habits/${habit.id}/checkin`, child, {});
    assert.equal(rejectedHabit.status, 200);
    const rejectedHabitId = rejectedHabit.body.data.record_id;
    recordIds.push(rejectedHabitId);
    const rejected = await request(base, 'POST', `/api/reviews/habit/${rejectedHabitId}/reject`, parent, {});
    assert.equal(rejected.status, 200);
    const rejectedCancel = await request(base, 'POST', `/api/reviews/habit/${rejectedHabitId}/cancel`, child, {});
    assert.equal(rejectedCancel.status, 409);
    assert.equal((await one('SELECT status FROM habit_checkins WHERE id=$1', [rejectedHabitId])).status, 'rejected');
    assert.equal((await one('SELECT status FROM reminder_instances WHERE id=$1', [habitDaily.id])).status, 'pending');
    assert.equal(await count("SELECT COUNT(*)::int AS count FROM reminder_instances WHERE rule_id=$1 AND kind='review_result' AND source_id=$2 AND review_status='rejected' AND status='pending'", [reviewRule.id, rejectedHabitId]), 1);

    const expectedTasks = await count("SELECT COUNT(*)::int AS count FROM task_completions WHERE child_id=$1 AND completed_date=$2::date AND status IN ('pending','approved')", [userIds.child, today]);
    const expectedHabits = await count("SELECT COUNT(*)::int AS count FROM habit_checkins WHERE child_id=$1 AND checkin_date=$2::date AND status IN ('pending','approved')", [userIds.child, today]);
    const dailyReport = await request(base, 'GET', `/api/reports/daily?date=${today}`, child);
    assert.equal(dailyReport.status, 200);
    assert.equal(dailyReport.body.data.report.tasks_completed, expectedTasks);
    assert.equal(dailyReport.body.data.report.habits_checked, expectedHabits);
    const habitStats = await request(base, 'GET', '/api/habits/statistics?period=week', child);
    assert.equal(habitStats.body.data.statistics.habits.find((item) => item.habit.id === habit.id).total_checkins, expectedHabits);

    const cancelledReviews = await request(base, 'GET', '/api/reviews?status=cancelled', parent);
    assert.equal(cancelledReviews.status, 200);
    const cancelledKeys = new Set(cancelledReviews.body.data.reviews.map((item) => `${item.kind}:${item.id}`));
    assert.ok(cancelledKeys.has(`task:${firstTaskId}`));
    assert.ok(cancelledKeys.has(`habit:${firstHabitId}`));
    assert.ok(cancelledKeys.has(`habit:${habitThirdId}`));

    const badgeList = await request(base, 'GET', '/api/badges', child);
    assert.equal(badgeList.body.data.badges.find((item) => item.id === badge.id).unlocked, true);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await pool.query('DELETE FROM audit_logs WHERE actor_id = ANY($1::int[])', [Object.values(userIds)]);
    await pool.query('DELETE FROM notifications WHERE child_id = ANY($1::int[])', [Object.values(userIds)]);
    await pool.query('DELETE FROM users WHERE id = ANY($1::int[])', [Object.values(userIds)]);
    if (previousReminderEnabled === undefined) delete process.env.REMINDER_ENABLED;
    else process.env.REMINDER_ENABLED = previousReminderEnabled;
    await pool.end();
  }
});

// 审核控制器
// 家长审核孩子提交的任务完成 / 习惯打卡记录
// 审核通过 → 发放积分 + status=approved；拒绝 → status=rejected；儿童撤销待审核 → status=cancelled
// 家长撤销审核 → 扣回积分 + 回到待审核

import { pool } from '../config/database.js';
import { awardPoints } from '../services/pointService.js';
import { logAudit } from '../services/auditService.js';
import { notifyChild, notifyChildOnly, runNotificationHook } from '../services/notificationService.js';
import {
  cancelSourceReminders,
  createReviewReminder,
  createReviewResultReminder,
  restoreSourceReminders,
  runReminderHook,
} from '../services/reminderService.js';
import { unlockHabitBadges } from './habitController.js';
import { unlockBadges } from '../services/badgeService.js';
import { addExpByChildId, HABIT_CHECKIN_PET_EXP } from '../services/petService.js';
import { AppError, NotFoundError, ForbiddenError, ValidationError } from '../middleware/errorHandler.js';

const assertReviewAccess = async (client, parentId, childId) => {
  const binding = await client.query(
    'SELECT id FROM parent_children WHERE parent_id = $1 AND child_id = $2',
    [parentId, childId]
  );
  if (binding.rows.length === 0) {
    throw new ForbiddenError('该儿童不在您的绑定列表中', 'CHILD_NOT_BOUND');
  }
};

/**
 * GET /api/reviews — 家长查看待审核记录
 * query: ?type=task|habit|all&status=pending|approved|rejected
 */
export const listReviews = async (req, res, next) => {
  try {
    const parentId = req.user.id;
    const { type = 'all', status = 'pending' } = req.query;

    const statusFilter = status && status !== 'all' ? ' AND r.status = $2' : '';
    const taskStatusFilter = status && status !== 'all' ? ' AND tc.status = $2' : '';
    const habitStatusFilter = status && status !== 'all' ? ' AND hc.status = $2' : '';
    const params = [parentId];
    if (statusFilter) params.push(status);

    const tasks = [];
    const habits = [];

    // 任务完成记录（按「我绑定的孩子」过滤，而非按任务创建者）
    // 多家长共管同一孩子时，孩子提交的记录属于孩子本人，任何绑定家长都应能审核
    if (type === 'all' || type === 'task') {
      const t = await pool.query(
        `SELECT tc.id, tc.child_id, tc.completed_date, tc.points_earned, tc.status,
                tc.created_at, tc.updated_at, tc.reviewed_at,
                t.title AS name, t.points, u.nickname AS child_name,
                COALESCE(rv.nickname, rv.username) AS reviewer_name
         FROM task_completions tc
         JOIN tasks t ON t.id = tc.task_id
         JOIN users u ON u.id = tc.child_id
         LEFT JOIN users rv ON rv.id = tc.reviewer_id
         WHERE tc.child_id IN (SELECT child_id FROM parent_children WHERE parent_id = $1)${taskStatusFilter}
         ORDER BY tc.created_at DESC
         LIMIT 100`,
        params
      );
      for (const r of t.rows) tasks.push({ ...r, kind: 'task' });
    }

    // 习惯打卡记录
    if (type === 'all' || type === 'habit') {
      const h = await pool.query(
        `SELECT hc.id, hc.child_id, hc.checkin_date, hc.status, hc.points_earned,
                hc.created_at, hc.updated_at, hc.reviewed_at,
                h.name, h.points, u.nickname AS child_name,
                COALESCE(rv.nickname, rv.username) AS reviewer_name
         FROM habit_checkins hc
         JOIN habits h ON h.id = hc.habit_id
         JOIN users u ON u.id = hc.child_id
         LEFT JOIN users rv ON rv.id = hc.reviewer_id
         WHERE hc.child_id IN (SELECT child_id FROM parent_children WHERE parent_id = $1)${habitStatusFilter}
         ORDER BY hc.created_at DESC
         LIMIT 100`,
        params
      );
      for (const r of h.rows) habits.push({ ...r, kind: 'habit' });
    }

    // 合并按时间排序
    const all = [...tasks, ...habits].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    res.json({ success: true, data: { reviews: all, total: all.length, pending: all.filter((r) => r.status === 'pending').length } });
  } catch (err) {
    next(err);
  }
};

/**
 * 审核通过（任务或习惯）
 * 校验归属 → status=approved → 发放积分（事务）
 */
const approveTask = async (client, recordId, reviewerId) => {
  const rec = await client.query(
    `SELECT tc.id, tc.task_id, tc.child_id, tc.status, t.parent_id, t.points, t.title,
            u.nickname AS child_name
     FROM task_completions tc JOIN tasks t ON t.id = tc.task_id
     JOIN users u ON u.id = tc.child_id
     WHERE tc.id = $1 FOR UPDATE`,
    [recordId]
  );
  if (rec.rows.length === 0) throw new NotFoundError('完成记录不存在');
  const r = rec.rows[0];
  await assertReviewAccess(client, reviewerId, r.child_id);
  if (r.status !== 'pending') throw new ValidationError('该记录已审核过');
  await client.query(
    `UPDATE task_completions
     SET status = 'approved', reviewer_id = $2, reviewed_at = NOW(), updated_at = NOW()
     WHERE id = $1`,
    [recordId, reviewerId]
  );
  await runReminderHook(client, () => cancelSourceReminders(client, {
    childId: r.child_id,
    kind: 'review',
    sourceId: recordId,
  }));
  let total = await awardPoints(r.child_id, r.points, `任务完成审核通过: ${r.title}`, client, 'task');
  // 累计完成任务达标解锁「完成任务」类徽章（与审核、积分同一事务）
  const badges = await unlockBadges(client, r.child_id, [{ type: 'tasks_completed' }]);
  total = badges.total ?? total;
  const pointsEarned = r.points + badges.points_earned;
  await runReminderHook(client, () => createReviewResultReminder(client, {
    childId: r.child_id,
    kind: 'task',
    sourceId: recordId,
    childName: r.child_name || '孩子',
    sourceName: r.title,
    reviewStatus: 'approved',
    pointsEarned,
    pointsBalance: total,
  }));
  // 通知孩子：审核通过是孩子唯一能感知到的正反馈，不通知就只能靠手动刷新页面
  const badgeNames = (badges.new_badges || []).map((b) => b.name);
  const badgeText = badgeNames.length > 0 ? `，解锁徽章「${badgeNames.join('」「')}」` : '';
  await runNotificationHook(client, () => notifyChildOnly(
    r.child_id, 'review',
    `家长通过了你的「${r.title}」任务，+${pointsEarned} 积分${badgeText}`,
    recordId, client
  ));
  return { points: r.points, total, points_earned: badges.points_earned, new_badges: badges.new_badges };
};

const approveHabit = async (client, recordId, reviewerId) => {
  const rec = await client.query(
    `SELECT hc.id, hc.habit_id, hc.child_id, hc.status, h.parent_id, h.points, h.name,
            u.nickname AS child_name
     FROM habit_checkins hc JOIN habits h ON h.id = hc.habit_id
     JOIN users u ON u.id = hc.child_id
     WHERE hc.id = $1 FOR UPDATE`,
    [recordId]
  );
  if (rec.rows.length === 0) throw new NotFoundError('打卡记录不存在');
  const r = rec.rows[0];
  await assertReviewAccess(client, reviewerId, r.child_id);
  if (r.status !== 'pending') throw new ValidationError('该记录已审核过');
  // 宠物经验与积分同一时机发放：审核通过才发，同时把发放值写进快照供撤销时扣回
  const petExpEarned = HABIT_CHECKIN_PET_EXP;
  await client.query(
    `UPDATE habit_checkins
     SET status = 'approved', points_earned = $2, pet_exp_earned = $4,
         reviewer_id = $3, reviewed_at = NOW(), updated_at = NOW()
     WHERE id = $1`,
    [recordId, r.points, reviewerId, petExpEarned]
  );
  await runReminderHook(client, () => cancelSourceReminders(client, {
    childId: r.child_id,
    kind: 'review',
    sourceId: recordId,
  }));
  let total = await awardPoints(r.child_id, r.points, `习惯打卡审核通过: ${r.name}`, client, 'habit');
  const habitBadges = await unlockHabitBadges(client, r.child_id, r.habit_id);
  // 打卡成功也养宠物：同一事务内加经验，失败则与积分一起回滚
  const pet = await addExpByChildId(r.child_id, petExpEarned, client);
  const petExpGained = pet ? Math.max(0, pet.gained) : 0;
  // 宠物升级达标解锁「宠物等级」类徽章
  const petBadges = await unlockBadges(client, r.child_id, [{ type: 'pet_level' }]);
  const badges = {
    new_badges: [...habitBadges.new_badges, ...petBadges.new_badges],
    points_earned: habitBadges.points_earned + petBadges.points_earned,
    streak: habitBadges.streak,
  };
  total = petBadges.total ?? habitBadges.total ?? total;
  const pointsEarned = r.points + badges.points_earned;
  await runReminderHook(client, () => createReviewResultReminder(client, {
    childId: r.child_id,
    kind: 'habit',
    sourceId: recordId,
    childName: r.child_name || '孩子',
    sourceName: r.name,
    reviewStatus: 'approved',
    pointsEarned,
    pointsBalance: total,
  }));
  // 习惯打卡可能连带解锁徽章，徽章是孩子最在意的反馈，一并写进同一条通知
  const badgeNames = (badges.new_badges || []).map((b) => b.name);
  const badgeText = badgeNames.length > 0 ? `，解锁徽章「${badgeNames.join('」「')}」` : '';
  const petText = petExpGained > 0 ? `，小狐狸 +${petExpGained} 经验` : '';
  await runNotificationHook(client, () => notifyChildOnly(
    r.child_id, 'review',
    `家长通过了你的「${r.name}」习惯打卡，+${pointsEarned} 积分${badgeText}${petText}`,
    recordId, client
  ));
  return { points: r.points, total, pet_exp_gained: petExpGained, ...badges };
};

const rejectRecord = async (client, table, kind, recordId, reviewerId) => {
  const sourceColumn = kind === 'task' ? 'task_id' : 'habit_id';
  const dateColumn = kind === 'task' ? 'completed_date' : 'checkin_date';
  const sourceTable = kind === 'task' ? 'tasks' : 'habits';
  const sourceNameColumn = kind === 'task' ? 'title' : 'name';
  const rec = await client.query(
    `SELECT r.id, r.child_id, r.status, r.${sourceColumn} AS source_id,
            r.${dateColumn}::text AS business_date, s.${sourceNameColumn} AS source_name,
            u.nickname AS child_name
     FROM ${table} r
     JOIN ${sourceTable} s ON s.id = r.${sourceColumn}
     JOIN users u ON u.id = r.child_id
     WHERE r.id = $1 FOR UPDATE OF r`,
    [recordId]
  );
  if (rec.rows.length === 0) throw new NotFoundError('记录不存在');
  const record = rec.rows[0];
  await assertReviewAccess(client, reviewerId, record.child_id);
  if (record.status !== 'pending') throw new ValidationError('该记录已审核过');
  await client.query(
    `UPDATE ${table}
     SET status = 'rejected', reviewer_id = $2, reviewed_at = NOW(), updated_at = NOW()
     WHERE id = $1`,
    [recordId, reviewerId]
  );
  await runReminderHook(client, async () => {
    await cancelSourceReminders(client, {
      childId: record.child_id,
      kind: 'review',
      sourceId: recordId,
    });
    if (kind === 'task') {
      await restoreSourceReminders(client, {
        childId: record.child_id,
        sourceId: record.source_id,
        businessDate: record.business_date,
      });
    }
  });
  await runReminderHook(client, () => createReviewResultReminder(client, {
    childId: record.child_id,
    kind,
    sourceId: recordId,
    childName: record.child_name || '孩子',
    sourceName: record.source_name,
    reviewStatus: 'rejected',
  }));
  // 拒绝同样要让孩子知道：否则孩子以为还在等审核，不能及时重做
  await runNotificationHook(client, () => notifyChildOnly(
    record.child_id, 'review',
    `家长没有通过你的「${record.source_name}」${kind === 'task' ? '任务' : '习惯打卡'}，可以调整后再试一次`,
    recordId, client
  ));
  return { childId: record.child_id, name: record.source_name };
};

/**
 * POST /api/reviews/:kind/:id/cancel — 儿童撤销自己的待审核记录
 */
export const cancelSubmission = async (req, res, next) => {
  const client = await pool.connect();
  let alreadyCancelled = false;

  try {
    const { kind } = req.params;
    const recordId = parseInt(req.params.id, 10);
    if (kind !== 'task' && kind !== 'habit') throw new ValidationError('kind 必须是 task 或 habit');
    if (Number.isNaN(recordId)) throw new ValidationError('记录 ID 必须为数字');

    const table = kind === 'task' ? 'task_completions' : 'habit_checkins';
    const sourceColumn = kind === 'task' ? 'task_id' : 'habit_id';
    const dateColumn = kind === 'task' ? 'completed_date' : 'checkin_date';
    const childId = req.user.id;

    await client.query('BEGIN');
    const rec = await client.query(
      `SELECT r.id, r.child_id, r.status,
              r.${sourceColumn} AS source_id, r.${dateColumn}::text AS business_date,
              u.nickname
       FROM ${table} r
       JOIN users u ON u.id = r.child_id
       WHERE r.id = $1 AND r.child_id = $2
       FOR UPDATE OF r`,
      [recordId, childId]
    );
    if (rec.rows.length === 0) throw new NotFoundError('记录不存在');

    const record = rec.rows[0];
    if (record.status === 'cancelled') {
      alreadyCancelled = true;
    } else {
      if (record.status !== 'pending') {
        throw new AppError('该记录已处理，请刷新后查看', 409, 'SUBMISSION_ALREADY_PROCESSED');
      }
      await client.query(
        `UPDATE ${table}
         SET status = 'cancelled', reviewer_id = NULL, reviewed_at = NULL, updated_at = NOW()
         WHERE id = $1`,
        [recordId]
      );
      await runReminderHook(client, async () => {
        await cancelSourceReminders(client, {
          childId,
          kind: 'review',
          sourceId: recordId,
        });
        if (kind === 'task') {
          await restoreSourceReminders(client, {
            childId,
            sourceId: record.source_id,
            businessDate: record.business_date,
          });
        }
      });
      await runNotificationHook(client, async () => {
        const kindName = kind === 'task' ? '任务' : '习惯';
        await notifyChild(childId, 'review',
          `${record.nickname || '孩子'} 已撤销待审核的${kindName}记录`, recordId, client);
      });
    }

    await client.query('COMMIT');
    if (!alreadyCancelled) {
      const actor = req.user;
      await logAudit(actor.id, actor.nickname || actor.username, 'cancel', `review_${kind}`, recordId,
        `儿童撤销待审核 ${kind === 'task' ? '任务' : '习惯'}记录 #${recordId}`);
    }
    res.json({ success: true, data: { id: recordId, status: 'cancelled', already_cancelled: alreadyCancelled } });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
};

/**
 * POST /api/reviews/:kind/:id/approve — 审核通过
 * kind: task | habit
 */
export const approveReview = async (req, res, next) => {
  const client = await pool.connect();
  try {
    const { kind } = req.params;
    const recordId = parseInt(req.params.id, 10);
    if (Number.isNaN(recordId)) throw new ValidationError('记录 ID 必须为数字');

    await client.query('BEGIN');
    let result;
    const reviewerId = req.user.id;
    if (kind === 'task') {
      result = await approveTask(client, recordId, reviewerId);
    } else if (kind === 'habit') {
      result = await approveHabit(client, recordId, reviewerId);
    } else {
      throw new ValidationError('kind 必须是 task 或 habit');
    }
    await client.query('COMMIT');
    // 操作日志：记录是哪个家长审核的
    const actor = req.user;
    await logAudit(actor.id, actor.nickname || actor.username, 'approve', `review_${kind}`, recordId,
      `审核通过 ${kind === 'task' ? '任务' : '习惯'}记录 #${recordId}，+${result.points}积分`);
    res.json({
      success: true,
      data: {
        id: recordId,
        status: 'approved',
        points_earned: result.points,
        total_points: result.total,
        new_badges: result.new_badges || [],
        badge_points_earned: result.points_earned || 0,
        pet_exp_gained: result.pet_exp_gained || 0,
        streak: result.streak,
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
 * POST /api/reviews/:kind/:id/reject — 拒绝
 */
export const rejectReview = async (req, res, next) => {
  const client = await pool.connect();
  try {
    const { kind } = req.params;
    const recordId = parseInt(req.params.id, 10);
    if (Number.isNaN(recordId)) throw new ValidationError('记录 ID 必须为数字');
    if (kind !== 'task' && kind !== 'habit') throw new ValidationError('kind 必须是 task 或 habit');

    await client.query('BEGIN');
    await rejectRecord(client, kind === 'task' ? 'task_completions' : 'habit_checkins', kind, recordId, req.user.id);
    await client.query('COMMIT');
    // 操作日志
    const actor = req.user;
    await logAudit(actor.id, actor.nickname || actor.username, 'reject', `review_${kind}`, recordId,
      `拒绝 ${kind === 'task' ? '任务' : '习惯'}记录 #${recordId}`);
    res.json({ success: true, data: { id: recordId, status: 'rejected' } });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
};

/**
 * POST /api/reviews/:kind/:id/revert — 撤销审核（仅家长）
 * 已通过 → 回到待审核 + 扣回当时发放的积分 + 通知孩子
 */
export const revertReview = async (req, res, next) => {
  const client = await pool.connect();
  try {
    const { kind } = req.params;
    const recordId = parseInt(req.params.id, 10);
    if (Number.isNaN(recordId)) throw new ValidationError('记录 ID 必须为数字');
    if (kind !== 'task' && kind !== 'habit') throw new ValidationError('kind 必须是 task 或 habit');

    await client.query('BEGIN');

    // 查记录（approved 才能撤销）
    let rec;
    if (kind === 'task') {
      rec = await client.query(
        `SELECT tc.id, tc.child_id, tc.points_earned, tc.status, t.title
         FROM task_completions tc JOIN tasks t ON t.id = tc.task_id
         WHERE tc.id = $1 FOR UPDATE`,
        [recordId]
      );
    } else {
      rec = await client.query(
        `SELECT hc.id, hc.child_id, hc.points_earned, hc.pet_exp_earned, hc.status, h.name
         FROM habit_checkins hc JOIN habits h ON h.id = hc.habit_id
         WHERE hc.id = $1 FOR UPDATE`,
        [recordId]
      );
    }
    if (rec.rows.length === 0) throw new NotFoundError('记录不存在');
    const r = rec.rows[0];
    await assertReviewAccess(client, req.user.id, r.child_id);
    if (r.status !== 'approved') throw new ValidationError('只有已通过的记录可以撤销');

    // 状态回到待审核，同时清空审核人记录（撤销后由下一位审核的家长重新记录）
    const table = kind === 'task' ? 'task_completions' : 'habit_checkins';
    await client.query(
      `UPDATE ${table}
       SET status = 'pending', reviewer_id = NULL, reviewed_at = NULL, updated_at = NOW()
       WHERE id = $1`,
      [recordId]
    );
    const child = await client.query('SELECT nickname FROM users WHERE id = $1', [r.child_id]);
    await runReminderHook(client, () => cancelSourceReminders(client, {
      childId: r.child_id,
      kind: 'review_result',
      sourceId: recordId,
    }));
    await runReminderHook(client, () => createReviewReminder(client, {
      childId: r.child_id,
      kind,
      sourceId: recordId,
      childName: child.rows[0]?.nickname || '孩子',
      sourceName: kind === 'task' ? r.title : r.name,
    }));

    // 扣回当时发放的积分（负值流水，直接更新用户积分 + 写流水）
    const points = r.points_earned || 0;
    let total = null;
    if (points > 0) {
      const name = kind === 'task' ? r.title : r.name;
      const balanceRes = await client.query(
        'SELECT points FROM users WHERE id = $1 FOR UPDATE',
        [r.child_id]
      );
      const current = balanceRes.rows[0]?.points ?? 0;
      const newBalance = Math.max(0, current - points);
      await client.query(
        'UPDATE users SET points = $1, updated_at = NOW() WHERE id = $2',
        [newBalance, r.child_id]
      );
      await client.query(
        `INSERT INTO point_ledger (child_id, change_amount, balance_after, source_type, description)
         VALUES ($1, $2, $3, 'revert', $4)`,
        [r.child_id, -points, newBalance, `审核撤销扣回: ${name}`]
      );
      total = newBalance;
    }

    // 撤销习惯打卡时按快照扣回宠物经验（任务不联动宠物经验，历史记录快照为 0 时不处理）
    let petExpReverted = 0;
    if (kind === 'habit' && (r.pet_exp_earned || 0) > 0) {
      const pet = await addExpByChildId(r.child_id, -r.pet_exp_earned, client);
      petExpReverted = pet ? Math.abs(pet.gained) : 0;
    }

    // 通知孩子（撤销后儿童端收到通知）
    // 用 notifyChildOnly 而不是 notifyChild：撤销是家长自己发起的动作，
    // 再给家长插一行只会让操作者收到「家长撤销了…」并给自己加角标
    await runNotificationHook(client, async () => {
      const kindName = kind === 'task' ? '任务' : '习惯';
      const name = kind === 'task' ? r.title : r.name;
      const revertText = petExpReverted > 0 ? '积分与宠物经验已扣回' : '积分已扣回';
      await notifyChildOnly(r.child_id, 'review', `家长撤销了「${name}」${kindName}的审核，${revertText}`, recordId, client);
    });

    await client.query('COMMIT');

    // 操作日志
    const actor = req.user;
    await logAudit(actor.id, actor.nickname || actor.username, 'revert', `review_${kind}`, recordId,
      `撤销 ${kind === 'task' ? '任务' : '习惯'}记录 #${recordId} 的审核，扣回 ${points} 积分`);

    res.json({ success: true, data: { id: recordId, status: 'pending', points_reverted: points, pet_exp_reverted: petExpReverted, total_points: total } });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
};

export default { listReviews, cancelSubmission, approveReview, rejectReview, revertReview };



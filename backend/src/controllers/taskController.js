// 任务控制器
// 处理任务的增删改查及完成逻辑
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

/** 校验 YYYY-MM-DD 且为真实日历日期（2026-13-99 → false） */
function isValidDateStr(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

/**
 * 工具函数：将任意输入规范化为 YYYY-MM-DD 格式的日期字符串
 * 不合法时抛出 ValidationError
 *
 * @param {string|undefined} input - 输入日期字符串
 * @returns {string} YYYY-MM-DD 格式日期
 */
const normalizeDate = (input) => {
  if (!input) return formatBusinessDate();
  const value = String(input).trim();
  if (!isValidDateStr(value)) {
    throw new ValidationError('日期格式无效，请使用 YYYY-MM-DD', 'INVALID_DATE');
  }
  return value;
};

const validateDateRange = (scheduledDate, endDate) => {
  if (scheduledDate && endDate && endDate < scheduledDate) {
    throw new ValidationError('结束日期不能早于任务日期', 'INVALID_DATE_RANGE');
  }
};

/**
 * GET /api/tasks — 获取任务列表
 *
 * 家长视角：返回该家长创建的所有任务 + 每个任务指定日期的完成状态
 * 儿童视角：返回所有活跃任务（is_active=true）+ 该儿童指定日期的完成状态
 *
 * query: ?date=YYYY-MM-DD（默认今天）, ?status=completed|pending
 */
export const getTasks = async (req, res, next) => {
  try {
    const { role, id: userId } = req.user;
    const date = normalizeDate(req.query.date);
    const { status } = req.query; // completed | pending，未指定则返回全部

    // 家长：查「我绑定孩子所属家庭」创建的任务；儿童：查自己家庭创建的活跃任务
    // LEFT JOIN task_completions：同一个查询里带上指定日期的完成情况
    // 儿童只需要自己的完成记录；家长需要每个孩子的完成记录（这里返回完成过的孩子列表）
    const sql =
      role === 'parent'
        ? `
          SELECT
            t.*,
            COALESCE(
              JSON_AGG(
                JSON_BUILD_OBJECT(
                  'completion_id', tc.id,
                  'child_id', tc.child_id,
                  'completed_date', tc.completed_date,
                  'points_earned', tc.points_earned
                )
              ) FILTER (WHERE tc.id IS NOT NULL),
              '[]'
            ) AS completions
          FROM tasks t
          LEFT JOIN task_completions tc
            ON tc.task_id = t.id AND tc.completed_date = $2
          WHERE t.parent_id IN (
            SELECT fp.parent_id FROM parent_children fp
            WHERE fp.child_id IN (
              SELECT cp.child_id FROM parent_children cp WHERE cp.parent_id = $1
            )
          )
          GROUP BY t.id
          ORDER BY t.sort_order ASC, t.id ASC
        `
        : `
          SELECT
            t.*,
            COALESCE(SUM(CASE WHEN tc.id IS NOT NULL AND tc.status = 'approved' THEN 1 ELSE 0 END), 0)::int AS today_count,
            COALESCE(SUM(CASE WHEN tc.id IS NOT NULL AND tc.status = 'pending' THEN 1 ELSE 0 END), 0)::int AS pending_count,
            COALESCE(MAX(tc.points_earned), 0) AS points_earned,
            COALESCE(
              JSON_AGG(
                JSON_BUILD_OBJECT('id', tc.id, 'created_at', tc.created_at)
                ORDER BY tc.created_at DESC, tc.id DESC
              ) FILTER (WHERE tc.status = 'pending'),
              '[]'::json
            ) AS pending_records
          FROM tasks t
          LEFT JOIN task_completions tc
            ON tc.task_id = t.id
            AND tc.child_id = $1
            AND tc.completed_date = $2
          WHERE t.is_active = true
            AND t.parent_id IN (SELECT parent_id FROM parent_children WHERE child_id = $1)
            AND (t.scheduled_date IS NULL OR t.scheduled_date = $2::date)
            AND (t.end_date IS NULL OR t.end_date >= $2::date)
          GROUP BY t.id
          ORDER BY COALESCE((
            SELECT o.sort_order
            FROM checkin_item_orders o
            WHERE o.child_id = $1 AND o.item_type = 'task' AND o.item_id = t.id
          ), t.sort_order, 0) ASC, t.id ASC
        `;

    const params = [userId, date];
    const result = await pool.query(sql, params);
    let tasks = result.rows;

    // 按 status 过滤（仅对儿童视角有意义：completed/pending）
    if (status && role === 'child') {
      if (status === 'completed') {
        tasks = tasks.filter((t) => t.today_count > 0);
      } else if (status === 'pending') {
        tasks = tasks.filter((t) => !(t.today_count > 0));
      } else {
        throw new ValidationError('status 参数仅支持 completed 或 pending', 'INVALID_STATUS');
      }
    }

    // ---- 儿童视角：附加本周打卡情况（周一至周日），用于卡片周格子 ----
    if (role === 'child' && tasks.length > 0) {
      const weekRange = getCurrentWeekRange();
      const taskIds = tasks.map((t) => t.id);

      // 一次批量查询，避免逐任务查询造成 N+1
      // 语义与习惯一致：approved 算打卡成功，pending 单独计数供前端显示待确认小圆点
      const weekResult = await pool.query(
        `SELECT task_id,
                completed_date,
                COUNT(*) FILTER (WHERE status = 'approved')::int AS approved_cnt,
                COUNT(*) FILTER (WHERE status = 'pending')::int AS pending_cnt
         FROM task_completions
         WHERE child_id = $1
           AND task_id = ANY($2::int[])
           AND completed_date >= $3::date
           AND completed_date <= $4::date
           AND status IN ('approved', 'pending')
         GROUP BY task_id, completed_date`,
        [userId, taskIds, weekRange.start, weekRange.end]
      );

      // 建立 task_id -> { 'YYYY-MM-DD': {approved, pending} } 索引
      const weekIndex = new Map();
      for (const row of weekResult.rows) {
        const key = String(row.task_id);
        if (!weekIndex.has(key)) weekIndex.set(key, new Map());
        const dateStr = row.completed_date instanceof Date
          ? formatBusinessDate(row.completed_date)
          : String(row.completed_date).slice(0, 10);
        weekIndex.get(key).set(dateStr, {
          approved: parseInt(row.approved_cnt, 10) || 0,
          pending: parseInt(row.pending_cnt, 10) || 0,
        });
      }

      tasks = tasks.map((task) => {
        const dayMap = weekIndex.get(String(task.id)) || new Map();
        const sched = task.scheduled_date ? String(task.scheduled_date).slice(0, 10) : null;
        const end = task.end_date ? String(task.end_date).slice(0, 10) : null;

        const week = weekRange.days.map((day) => {
          const stat = dayMap.get(day.date);
          const approved = stat ? stat.approved : 0;
          const pending = stat ? stat.pending : 0;

          // 该任务在当天是否「本应存在」：
          //   - scheduled_date 非空：仅在当天出现，其余日期不算漏打
          //   - end_date：结束日之后不算漏打
          //   - repeat_type='once'：一次性任务，除完成日外不算漏打
          let applicable = true;
          if (sched && sched !== day.date) applicable = false;
          if (end && day.date > end) applicable = false;
          if (task.repeat_type === 'once' && !stat) applicable = false;

          return {
            date: day.date,
            weekday: day.weekday,
            approved,
            pending,
            is_today: day.date === weekRange.today,
            is_future: day.date > weekRange.today,
            // 不适用：任务当天本就不存在，前端渲染为空白而非「未打卡」
            not_applicable: !applicable,
          };
        });

        return { ...task, week };
      });
    }

    return res.json({
      success: true,
      data: tasks,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/tasks — 创建任务（仅家长）
 * body: { title, description?, points?, repeat_type?, category? }
 */
export const createTask = async (req, res, next) => {
  try {
    const { title, description, points, repeat_type, category, daily_limit, scheduled_date, end_date } = req.body;
    const parentId = req.user.id;

    // 每日可完成次数（1-20，默认 3）
    let dailyLimit = parseInt(daily_limit, 10);
    if (Number.isNaN(dailyLimit) || dailyLimit < 1 || dailyLimit > 20) {
      dailyLimit = 3;
    }

    // 日期字段校验（YYYY-MM-DD + 真实日历日期）
    const sched = scheduled_date ? String(scheduled_date).trim() : null;
    const end = end_date ? String(end_date).trim() : null;
    if (sched && !isValidDateStr(sched)) throw new ValidationError('scheduled_date 格式必须为 YYYY-MM-DD');
    if (end && !isValidDateStr(end)) throw new ValidationError('end_date 格式必须为 YYYY-MM-DD');
    validateDateRange(sched, end);

    const result = await pool.query(
      `INSERT INTO tasks (parent_id, title, description, points, repeat_type, category, daily_limit, scheduled_date, end_date, sort_order)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9,
         (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM tasks WHERE parent_id = $1))
       RETURNING *`,
      [
        parentId,
        title,
        description || null,
        points ?? 5,
        repeat_type || 'daily',
        category || 'study',
        dailyLimit,
        sched,
        end,
      ]
    );

    // 操作日志
    await logAudit(req.user.id, req.user.nickname || req.user.username, 'create', 'task', result.rows[0].id,
      `创建任务「${title}」（+${points ?? 5}积分/次，每日${dailyLimit}次）`);

    return res.status(201).json({
      success: true,
      data: result.rows[0],
    });
  } catch (err) {
    next(err);
  }
};

/**
 * PUT /api/tasks/:id — 修改任务（仅家长，且须为本人创建的任务）
 * 可修改: title, description, points, repeat_type, category, is_active
 */
export const updateTask = async (req, res, next) => {
  try {
    const taskId = parseInt(req.params.id, 10);
    if (Number.isNaN(taskId)) {
      throw new ValidationError('任务 ID 必须为数字', 'INVALID_TASK_ID');
    }

    // 先校验任务存在且属于当前家长所在的家庭（多家长共管，口径与列表一致）
    const ownerCheck = await pool.query(
      `SELECT id, scheduled_date, end_date FROM tasks WHERE id = $1 AND parent_id IN ${familyParentIdsSubquery('$2')}`,
      [taskId, req.user.id]
    );

    if (ownerCheck.rows.length === 0) {
      // 不区分"不存在"和"无权"以避免信息泄露
      throw new NotFoundError('任务不存在或无权操作', 'TASK_NOT_FOUND');
    }

    // 动态构建更新字段，只更新请求中实际提供的字段
    const allowedFields = [
      'title',
      'description',
      'points',
      'repeat_type',
      'category',
      'is_active',
      'daily_limit',
      'scheduled_date',
      'end_date',
    ];
    const updates = [];
    const values = [];
    const currentTask = ownerCheck.rows[0];
    let nextScheduledDate = currentTask.scheduled_date ? String(currentTask.scheduled_date).slice(0, 10) : null;
    let nextEndDate = currentTask.end_date ? String(currentTask.end_date).slice(0, 10) : null;
    let paramIndex = 1;

    for (const field of allowedFields) {
      if (req.body[field] !== undefined) {
        let value = req.body[field];
        if (field === 'daily_limit') {
          // 每日可完成次数（1-20）
          const dl = parseInt(value, 10);
          value = Number.isNaN(dl) || dl < 1 || dl > 20 ? 3 : dl;
        }
        if (field === 'scheduled_date' || field === 'end_date') {
          // 日期字段校验：空字符串 → NULL；否则必须 YYYY-MM-DD（真实日历日期）
          if (value === null || value === '') {
            value = null;
          } else {
            const s = String(value).trim();
            if (!isValidDateStr(s)) {
              throw new ValidationError(`${field} 格式必须为 YYYY-MM-DD`);
            }
            value = s;
          }
          if (field === 'scheduled_date') nextScheduledDate = value;
          if (field === 'end_date') nextEndDate = value;
        }
        updates.push(`${field} = $${paramIndex}`);
        values.push(value);
        paramIndex += 1;
      }
    }

    if (updates.length === 0) {
      throw new ValidationError('没有可更新的字段', 'NO_UPDATE_FIELDS');
    }

    validateDateRange(nextScheduledDate, nextEndDate);

    // 加上 updated_at 字段
    updates.push(`updated_at = NOW()`);
    values.push(taskId);

    const result = await pool.query(
      `UPDATE tasks SET ${updates.join(', ')} WHERE id = $${paramIndex} RETURNING *`,
      values
    );

    // 操作日志
    await logAudit(req.user.id, req.user.nickname || req.user.username, 'update', 'task', taskId,
      `修改任务「${req.body.title || result.rows[0]?.title || taskId}」`);

    return res.json({
      success: true,
      data: result.rows[0],
    });
  } catch (err) {
    next(err);
  }
};

/**
 * DELETE /api/tasks/:id — 删除任务（仅家长，且须为本人创建的任务）
 * 采用硬删除（ON DELETE CASCADE 会连带删除 task_completions 记录）
 */
export const deleteTask = async (req, res, next) => {
  try {
    const taskId = parseInt(req.params.id, 10);
    if (Number.isNaN(taskId)) {
      throw new ValidationError('任务 ID 必须为数字', 'INVALID_TASK_ID');
    }

    const ownerCheck = await pool.query(
      `SELECT id FROM tasks WHERE id = $1 AND parent_id IN ${familyParentIdsSubquery('$2')}`,
      [taskId, req.user.id]
    );

    if (ownerCheck.rows.length === 0) {
      throw new NotFoundError('任务不存在或无权操作', 'TASK_NOT_FOUND');
    }

    await pool.query('DELETE FROM tasks WHERE id = $1', [taskId]);

    // 操作日志
    await logAudit(req.user.id, req.user.nickname || req.user.username, 'delete', 'task', taskId,
      `删除任务 #${taskId}`);

    return res.json({
      success: true,
      data: { message: '任务已删除' },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/tasks/:id/complete — 完成任务（仅儿童）
 *
 * 防重复领取积分逻辑：
 *   1. 查任务是否存在且 active
 *   2. 查 task_completions 是否已有该 (task_id, child_id, today) 记录
 *   3. 如已存在，返回 400 "今日已完成该任务"
 *   4. 插入 task_completions，points_earned 由后端从 tasks 表读取（不信任前端）
 *   5. 调用 pointService.awardPoints 发放积分
 *   6. 全部在事务中执行，利用联合唯一约束 + 事务双重保障
 */
export const completeTask = async (req, res, next) => {
  const client = await pool.connect();

  try {
    const taskId = parseInt(req.params.id, 10);
    if (Number.isNaN(taskId)) {
      throw new ValidationError('任务 ID 必须为数字', 'INVALID_TASK_ID');
    }

    const childId = req.user.id;
    const today = normalizeDate();

    await client.query('BEGIN');

    // 1. 查任务是否存在且活跃（行锁，防止任务在完成过程中被修改）
    const taskResult = await client.query(
      `SELECT id, title, points, is_active, daily_limit,
              scheduled_date::text AS scheduled_date, end_date::text AS end_date
       FROM tasks t
       WHERE t.id = $1
         AND t.parent_id IN (SELECT parent_id FROM parent_children WHERE child_id = $2)
       FOR UPDATE OF t`,
      [taskId, childId]
    );

    if (taskResult.rows.length === 0) {
      throw new NotFoundError('任务不存在', 'TASK_NOT_FOUND');
    }

    const task = taskResult.rows[0];
    if (!task.is_active) {
      throw new ForbiddenError('该任务已停用，无法完成', 'TASK_INACTIVE');
    }

    const scheduledDate = task.scheduled_date ? String(task.scheduled_date).slice(0, 10) : null;
    const endDate = task.end_date ? String(task.end_date).slice(0, 10) : null;
    if ((scheduledDate && scheduledDate !== today) || (endDate && today > endDate)) {
      throw new ValidationError('当前日期不在任务有效期内', 'TASK_NOT_AVAILABLE');
    }

    // 2. 查今日已通过审核的完成次数（多次完成：每天最多 daily_limit 次；待审核/被拒不计）
    const countResult = await client.query(
      `SELECT COUNT(*) AS cnt FROM task_completions
       WHERE task_id = $1 AND child_id = $2 AND completed_date = $3 AND status IN ('pending', 'approved')`,
      [taskId, childId, today]
    );

    const dailyLimit = task.daily_limit ?? 3;
    if (parseInt(countResult.rows[0].cnt, 10) >= dailyLimit) {
      // 3. 今日已达上限，拒绝继续完成
      throw new ValidationError(`今日已完成 ${dailyLimit} 次，已达上限`, 'TASK_LIMIT_REACHED');
    }

    // 4. 插入完成记录（pending，待家长审核，审核通过后才发积分）
    const completion = await client.query(
      `INSERT INTO task_completions (task_id, child_id, completed_date, points_earned, status)
       VALUES ($1, $2, $3, $4, 'pending')
       RETURNING id`,
      [taskId, childId, today, task.points]
    );

    const child = await client.query('SELECT nickname FROM users WHERE id = $1', [childId]);
    const childName = child.rows[0]?.nickname || '孩子';
    await runReminderHook(client, async () => {
      await cancelSourceReminders(client, {
        childId,
        kind: 'task',
        sourceId: taskId,
        businessDate: today,
      });
      await createReviewReminder(client, {
        childId,
        kind: 'task',
        sourceId: completion.rows[0].id,
        childName,
        sourceName: task.title,
      });
    });

    // 5. 通知绑定家长：有任务待审核
    await runNotificationHook(client, async () => {
      await notifyParents(
        childId,
        'review',
        `${childName} 完成了任务「${task.title}」（+${task.points}积分），等待审核`,
        null,
        client
      );
    });

    // 5. 提交事务（积分在家长审核通过时发放）
    await client.query('COMMIT');

    return res.json({
      success: true,
      data: {
        status: 'pending',
        record_id: completion.rows[0].id,
        message: '已完成，等待家长审核',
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

export const reorderTasks = async (req, res, next) => {
  const client = await pool.connect();

  try {
    const childId = req.user.id;
    const ids = Array.isArray(req.body.ids) ? req.body.ids.map((id) => Number(id)) : [];
    if (ids.length === 0 || ids.length > 500 || ids.some((id) => !Number.isInteger(id) || id <= 0) || new Set(ids).size !== ids.length) {
      throw new ValidationError('任务顺序格式无效', 'INVALID_TASK_ORDER');
    }

    await client.query('BEGIN');
    const visible = await client.query(
      `SELECT t.id FROM tasks t
       WHERE t.id = ANY($1::int[])
         AND t.is_active = true
         AND t.parent_id IN (SELECT parent_id FROM parent_children WHERE child_id = $2)`,
      [ids, childId]
    );
    if (visible.rowCount !== ids.length) {
      throw new ValidationError('任务列表已变化，请刷新后重试', 'TASK_ORDER_STALE');
    }

    await client.query(
      `INSERT INTO checkin_item_orders (child_id, item_type, item_id, sort_order, updated_at)
       SELECT $1, 'task', item_id, position - 1, NOW()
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
  getTasks,
  createTask,
  updateTask,
  deleteTask,
  completeTask,
  reorderTasks,
};

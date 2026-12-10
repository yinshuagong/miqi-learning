import { randomUUID } from 'node:crypto';
import { pool } from '../config/database.js';
import { BUSINESS_TIME_ZONE, formatBusinessDate } from '../utils/businessDate.js';

const MAX_ATTEMPTS = 3;
const RETRY_MINUTES = [1, 5, 15];
const LATE_TOLERANCE_MS = 30 * 60 * 1000;
const REVIEW_BATCH_WINDOW_MS = 2 * 60 * 1000;
const pendingOutcomes = new Map();
const outcomeKey = (instance) => `${instance.id}:${instance.attempts}`;

export const getRuleSpeakerTargets = (rule) => {
  const targets = Array.isArray(rule?.speaker_targets) ? rule.speaker_targets : [];
  return targets.length ? targets : [rule?.speaker_target || 'touchscreen'];
};

const dedupeKeyForTarget = (baseKey, targets, target) => (
  targets.length > 1 ? `${baseKey}:${target}` : baseKey
);

const timeToMinutes = (time) => {
  const [hours, minutes] = String(time).split(':').map(Number);
  return hours * 60 + minutes;
};

const getShanghaiClock = (date) => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: BUSINESS_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const value = (type) => parts.find((part) => part.type === type)?.value;
  return `${value('hour')}:${value('minute')}`;
};

export const zonedDateTimeToUtc = (date, time) => new Date(`${date}T${String(time).slice(0, 5)}:00+08:00`);

export const isQuietTime = (time, quietStart, quietEnd) => {
  if (quietStart === quietEnd) return false;
  const current = timeToMinutes(time);
  const start = timeToMinutes(quietStart);
  const end = timeToMinutes(quietEnd);
  return start < end ? current >= start && current < end : current >= start || current < end;
};

const nextQuietEnd = (date, quietStart, quietEnd) => {
  const time = getShanghaiClock(date);
  const current = timeToMinutes(time);
  const start = timeToMinutes(quietStart);
  const end = timeToMinutes(quietEnd);
  const businessDate = formatBusinessDate(date);
  if (start < end || current < end) {
    return zonedDateTimeToUtc(businessDate, quietEnd);
  }
  const nextDate = new Date(`${businessDate}T00:00:00Z`);
  nextDate.setUTCDate(nextDate.getUTCDate() + 1);
  return zonedDateTimeToUtc(formatBusinessDate(nextDate), quietEnd);
};

const renderMessage = (template, variables, fallback) => {
  const source = template?.trim() || fallback;
  return Object.entries(variables).reduce(
    (message, [key, value]) => message.replaceAll(`{${key}}`, String(value ?? '')),
    source
  );
};

export const runReminderHook = async (client, operation) => {
  if (process.env.REMINDER_ENABLED !== 'true') return;
  await client.query('SAVEPOINT miqi_reminder');
  try {
    await operation();
    await client.query('RELEASE SAVEPOINT miqi_reminder');
  } catch (err) {
    await client.query('ROLLBACK TO SAVEPOINT miqi_reminder');
    await client.query('RELEASE SAVEPOINT miqi_reminder');
    console.error('[reminder] 事务内提醒处理失败:', err.message);
  }
};

export const cancelSourceReminders = async (client, { childId, kind, sourceId, businessDate = null }) => {
  const params = [childId, kind, sourceId];
  let dateFilter = '';
  if (businessDate) {
    params.push(businessDate);
    dateFilter = ' AND business_date = $4::date';
  }
  const acceptedPendingIds = [...pendingOutcomes.values()]
    .filter(({ outcome }) => outcome.accepted)
    .map(({ instance }) => instance.id);
  let acceptedFilter = '';
  if (acceptedPendingIds.length) {
    params.push(acceptedPendingIds);
    acceptedFilter = ` AND id <> ALL($${params.length}::int[])`;
  }
  await client.query(
    `UPDATE reminder_instances
     SET status = 'cancelled', updated_at = NOW()
     WHERE child_id = $1 AND kind = $2 AND source_id = $3
       AND status IN ('pending', 'processing')${dateFilter}${acceptedFilter}`,
    params
  );
};

export const createReviewReminder = async (client, { childId, kind, sourceId, childName, sourceName }) => {
  const businessDate = formatBusinessDate();
  const rules = await client.query(
    `SELECT * FROM reminder_rules
     WHERE child_id = $1 AND kind = 'review' AND enabled = TRUE
       AND (starts_on IS NULL OR starts_on <= $2::date)
       AND (ends_on IS NULL OR ends_on >= $2::date)
     ORDER BY created_at ASC, id ASC
     LIMIT 1
     FOR UPDATE`,
    [childId, businessDate]
  );
  const rule = rules.rows[0];
  if (!rule) return null;

  const kindName = kind === 'task' ? '任务' : '习惯';
  const message = renderMessage(
    rule.message_template,
    { child: childName, source: sourceName, title: rule.title },
    `${childName}提交了${kindName}「${sourceName}」，请审核`
  );
  let scheduledAt = new Date(Date.now() + rule.delay_minutes * 60 * 1000);
  if (isQuietTime(getShanghaiClock(scheduledAt), rule.quiet_start, rule.quiet_end)) {
    scheduledAt = nextQuietEnd(scheduledAt, rule.quiet_start, rule.quiet_end);
  }

  const targets = getRuleSpeakerTargets(rule);
  const baseKey = `review:${kind}:${sourceId}:${businessDate}`;
  let first = null;
  for (const target of targets) {
    const result = await client.query(
      `INSERT INTO reminder_instances
         (rule_id, parent_id, child_id, kind, source_id, business_date, scheduled_at,
          status, message, speaker_target, dedupe_key, next_attempt_at)
       VALUES ($1, $2, $3, 'review', $4, $5, $6, 'pending', $7, $8, $9, $6)
       ON CONFLICT (dedupe_key) DO UPDATE SET
         rule_id = EXCLUDED.rule_id, parent_id = EXCLUDED.parent_id,
         status = 'pending', scheduled_at = EXCLUDED.scheduled_at,
         message = EXCLUDED.message, speaker_target = EXCLUDED.speaker_target,
         delivery_key = md5(random()::text || clock_timestamp()::text),
         delivery_batch_key = NULL,
         attempts = 0, next_attempt_at = EXCLUDED.scheduled_at, lease_until = NULL,
         accepted_at = NULL, last_error = NULL, updated_at = NOW()
       WHERE reminder_instances.status IN ('cancelled', 'failed', 'accepted')
       RETURNING id`,
      [
        rule.id,
        rule.parent_id,
        childId,
        sourceId,
        businessDate,
        scheduledAt,
        message,
        target,
        dedupeKeyForTarget(baseKey, targets, target),
      ]
    );
    if (!first && result.rows[0]) first = result.rows[0];
  }
  return first;
};

export const createReviewResultReminder = async (client, {
  childId, kind, sourceId, childName, sourceName, reviewStatus,
  pointsEarned = null, pointsBalance = null,
}) => {
  const businessDate = formatBusinessDate();
  const rules = await client.query(
    `SELECT * FROM reminder_rules
     WHERE child_id = $1 AND kind = 'review' AND enabled = TRUE
       AND (starts_on IS NULL OR starts_on <= $2::date)
       AND (ends_on IS NULL OR ends_on >= $2::date)
     ORDER BY created_at ASC, id ASC
     LIMIT 1
     FOR UPDATE`,
    [childId, businessDate]
  );
  const rule = rules.rows[0];
  if (!rule) return null;

  const kindName = kind === 'task' ? '任务' : '习惯';
  const statusText = reviewStatus === 'approved' ? '审核通过' : '审核未通过';
  const pointsText = reviewStatus === 'approved' && Number.isFinite(pointsEarned)
    ? `，本次一共获得 ${pointsEarned} 积分${Number.isFinite(pointsBalance) ? `，总共剩余 ${pointsBalance} 积分` : ''}`
    : '';
  const message = `${childName}，${kindName}「${sourceName}」${statusText}${pointsText}`;
  let scheduledAt = new Date();
  if (isQuietTime(getShanghaiClock(scheduledAt), rule.quiet_start, rule.quiet_end)) {
    scheduledAt = nextQuietEnd(scheduledAt, rule.quiet_start, rule.quiet_end);
  }

  const targets = getRuleSpeakerTargets(rule);
  const baseKey = `review_result:${kind}:${sourceId}:${businessDate}`;
  let first = null;
  for (const target of targets) {
    const result = await client.query(
      `INSERT INTO reminder_instances
         (rule_id, parent_id, child_id, kind, source_id, business_date, scheduled_at,
          status, message, speaker_target, review_status, dedupe_key, next_attempt_at,
          points_earned, points_balance)
       VALUES ($1, $2, $3, 'review_result', $4, $5, $6, 'pending', $7, $8, $9, $10, $6,
               $11, $12)
       ON CONFLICT (dedupe_key) DO UPDATE SET
         rule_id = EXCLUDED.rule_id, parent_id = EXCLUDED.parent_id,
         status = 'pending', scheduled_at = EXCLUDED.scheduled_at,
         message = EXCLUDED.message, speaker_target = EXCLUDED.speaker_target,
         review_status = EXCLUDED.review_status,
         delivery_key = md5(random()::text || clock_timestamp()::text),
         delivery_batch_key = NULL,
         attempts = 0, next_attempt_at = EXCLUDED.next_attempt_at, lease_until = NULL,
         accepted_at = NULL, last_error = NULL,
         points_earned = EXCLUDED.points_earned, points_balance = EXCLUDED.points_balance,
         updated_at = NOW()
       WHERE reminder_instances.status IN ('cancelled', 'failed', 'accepted')
       RETURNING id`,
      [
        rule.id,
        rule.parent_id,
        childId,
        sourceId,
        businessDate,
        scheduledAt,
        message,
        target,
        reviewStatus,
        dedupeKeyForTarget(baseKey, targets, target),
        pointsEarned,
        pointsBalance,
      ]
    );
    if (!first && result.rows[0]) first = result.rows[0];
  }
  return first;
};

export const restoreSourceReminders = async (client, { childId, sourceId, businessDate }) => {
  const source = await client.query(
    `SELECT s.is_active, s.scheduled_date::text AS scheduled_date, s.end_date::text AS end_date,
            EXISTS (
              SELECT 1 FROM task_completions tc
              WHERE tc.task_id = s.id AND tc.child_id = $2 AND tc.completed_date = $3::date
                AND tc.status IN ('pending', 'approved')
            ) AS has_active_record
     FROM tasks s
     WHERE s.id = $1
       AND s.parent_id IN (SELECT parent_id FROM parent_children WHERE child_id = $2)
     FOR SHARE OF s`,
    [sourceId, childId, businessDate]
  );
  const sourceRow = source.rows[0];
  if (!sourceRow?.is_active || sourceRow.has_active_record) return 0;
  const scheduledDate = sourceRow.scheduled_date || null;
  const endDate = sourceRow.end_date || null;
  if ((scheduledDate && scheduledDate !== businessDate) || (endDate && businessDate > endDate)) return 0;

  const instances = await client.query(
    `SELECT i.id, r.quiet_start, r.quiet_end, r.starts_on::text AS starts_on, r.ends_on::text AS ends_on
     FROM reminder_instances i
     JOIN reminder_rules r ON r.id = i.rule_id
     WHERE i.child_id = $1 AND i.kind = 'task' AND i.source_id = $2
       AND i.business_date = $3::date AND i.status IN ('cancelled', 'accepted', 'failed')
       AND r.enabled = TRUE
       AND (r.starts_on IS NULL OR r.starts_on <= $3::date)
       AND (r.ends_on IS NULL OR r.ends_on >= $3::date)
     FOR UPDATE OF i`,
    [childId, sourceId, businessDate]
  );

  const now = new Date();
  let restored = 0;
  for (const instance of instances.rows) {
    const scheduledAt = isQuietTime(getShanghaiClock(now), instance.quiet_start, instance.quiet_end)
      ? nextQuietEnd(now, instance.quiet_start, instance.quiet_end)
      : now;
    const result = await client.query(
      `UPDATE reminder_instances
       SET status = 'pending', scheduled_at = $2, next_attempt_at = $2,
           attempts = 0, lease_until = NULL, accepted_at = NULL, last_error = NULL,
           delivery_key = md5(random()::text || clock_timestamp()::text), updated_at = NOW()
       WHERE id = $1 AND status IN ('cancelled', 'accepted', 'failed')`,
      [instance.id, scheduledAt]
    );
    restored += result.rowCount;
  }
  return restored;
};

const defaultRuleMessage = (rule, childName, sourceName) => {
  if (rule.kind === 'task') return `${childName}，该完成任务「${sourceName}」啦`;
  if (rule.kind === 'habit') return `${childName}，记得打卡习惯「${sourceName}」`;
  return rule.title;
};

// 与网页端和小程序保持一致：周日=1，周一=2，……，周六=64。
const weekdayBit = (businessDate) => {
  const weekday = new Date(`${businessDate}T00:00:00Z`).getUTCDay();
  return 1 << weekday;
};

export const generateDailyInstances = async (now = new Date()) => {
  const businessDate = formatBusinessDate(now);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const rules = await client.query(
      `SELECT * FROM reminder_rules
       WHERE enabled = TRUE
         AND kind IN ('task', 'habit', 'custom')
         AND (starts_on IS NULL OR starts_on <= $1::date)
         AND (ends_on IS NULL OR ends_on >= $1::date)
         AND (days_of_week & $2) <> 0
       ORDER BY id ASC
       FOR UPDATE`,
      [businessDate, weekdayBit(businessDate)]
    );

    for (const rule of rules.rows) {
      let childName = '孩子';
      let sourceName = rule.title;
      let available = true;
      let completed = false;
      const child = await client.query('SELECT nickname FROM users WHERE id = $1', [rule.child_id]);
      childName = child.rows[0]?.nickname || childName;

      if (rule.kind === 'task') {
        const source = await client.query(
          `SELECT title, is_active, scheduled_date::text AS scheduled_date, end_date::text AS end_date
           FROM tasks t
           WHERE t.id = $1
             AND t.parent_id IN (SELECT parent_id FROM parent_children WHERE child_id = $2)
           FOR SHARE OF t`,
          [rule.source_id, rule.child_id]
        );
        const task = source.rows[0];
        const scheduledDate = task?.scheduled_date ? String(task.scheduled_date).slice(0, 10) : null;
        const endDate = task?.end_date ? String(task.end_date).slice(0, 10) : null;
        available = Boolean(
          task?.is_active
          && (!scheduledDate || scheduledDate === businessDate)
          && (!endDate || businessDate <= endDate)
        );
        sourceName = task?.title || sourceName;
        if (available) {
          const completion = await client.query(
            `SELECT id FROM task_completions
             WHERE task_id = $1 AND child_id = $2 AND completed_date = $3::date
               AND status IN ('pending', 'approved')
             LIMIT 1`,
            [rule.source_id, rule.child_id, businessDate]
          );
          completed = completion.rows.length > 0;
        }
      } else if (rule.kind === 'habit') {
        const source = await client.query(
          `SELECT name, is_active FROM habits h
           WHERE h.id = $1
             AND h.parent_id IN (SELECT parent_id FROM parent_children WHERE child_id = $2)
           FOR SHARE OF h`,
          [rule.source_id, rule.child_id]
        );
        const habit = source.rows[0];
        available = Boolean(habit?.is_active);
        sourceName = habit?.name || sourceName;
      }

      if (!available) {
        await client.query(
          `UPDATE reminder_instances SET status = 'cancelled', updated_at = NOW()
           WHERE rule_id = $1 AND business_date = $2::date
             AND status IN ('pending', 'processing')`,
          [rule.id, businessDate]
        );
        continue;
      }

      const scheduledAt = zonedDateTimeToUtc(businessDate, rule.time_of_day);
      const quiet = isQuietTime(rule.time_of_day, rule.quiet_start, rule.quiet_end);
      const late = now.getTime() > scheduledAt.getTime() + LATE_TOLERANCE_MS;
      const status = completed ? 'cancelled' : quiet || late ? 'skipped' : 'pending';
      const message = renderMessage(
        rule.message_template,
        { child: childName, source: sourceName, title: rule.title },
        defaultRuleMessage(rule, childName, sourceName)
      );

      const targets = getRuleSpeakerTargets(rule);
      const baseKey = `rule:${rule.id}:${businessDate}`;
      for (const target of targets) {
        await client.query(
          `INSERT INTO reminder_instances
             (rule_id, parent_id, child_id, kind, source_id, business_date, scheduled_at,
              status, message, speaker_target, dedupe_key, next_attempt_at)
           VALUES ($1, $2, $3, $4, $5, $6::date, $7::timestamptz,
              $8::varchar, $9, $10, $11, CASE WHEN $8::varchar = 'pending' THEN $7::timestamptz ELSE NULL::timestamptz END)
           ON CONFLICT (dedupe_key) DO UPDATE SET
             rule_id = EXCLUDED.rule_id, parent_id = EXCLUDED.parent_id,
             child_id = EXCLUDED.child_id, kind = EXCLUDED.kind, source_id = EXCLUDED.source_id,
             business_date = EXCLUDED.business_date, scheduled_at = EXCLUDED.scheduled_at,
             status = EXCLUDED.status, message = EXCLUDED.message,
             speaker_target = EXCLUDED.speaker_target,
             delivery_key = md5(random()::text || clock_timestamp()::text),
             attempts = 0, next_attempt_at = EXCLUDED.next_attempt_at, lease_until = NULL,
             accepted_at = NULL, last_error = NULL, updated_at = NOW()
           WHERE reminder_instances.status IN ('skipped', 'cancelled', 'failed')`,
          [
            rule.id,
            rule.parent_id,
            rule.child_id,
            rule.kind,
            rule.source_id,
            businessDate,
            scheduledAt,
            status,
            message,
            target,
            dedupeKeyForTarget(baseKey, targets, target),
          ]
        );
      }
    }

    await client.query('COMMIT');
    return { businessDate, rules: rules.rows.length };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

const positiveInt = (value, fallback) => {
  const parsed = parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const webhookConfig = () => ({
  enabled: process.env.REMINDER_ENABLED === 'true',
  url: process.env.REMINDER_WEBHOOK_URL || '',
  token: process.env.REMINDER_WEBHOOK_TOKEN || '',
  timeoutMs: positiveInt(process.env.REMINDER_HTTP_TIMEOUT_MS, 10000),
});

export const getReminderStatus = () => {
  const config = webhookConfig();
  return {
    enabled: config.enabled,
    configured: Boolean(config.url),
    timezone: BUSINESS_TIME_ZONE,
    interval_ms: positiveInt(process.env.REMINDER_POLL_INTERVAL_MS, 60000),
  };
};

const persistOutcome = async (instance, outcome) => {
  try {
    await finishInstance(instance, outcome);
    pendingOutcomes.delete(outcomeKey(instance));
    return true;
  } catch (err) {
    pendingOutcomes.set(outcomeKey(instance), { instance, outcome });
    console.error('[reminder] 投递结果落库失败，将在后续扫描重试:', err.message);
    return false;
  }
};

const flushPendingOutcomes = async () => {
  for (const { instance, outcome } of [...pendingOutcomes.values()]) {
    await persistOutcome(instance, outcome);
  }
};

const newBatchKey = () => randomUUID().replaceAll('-', '');

const claimDueInstances = async (limit, excludedIds = []) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `UPDATE reminder_instances
       SET status = 'skipped', next_attempt_at = NULL, lease_until = NULL, updated_at = NOW()
       WHERE (status = 'pending' OR (status = 'processing' AND lease_until < NOW()))
         AND kind NOT IN ('review', 'review_result')
         AND scheduled_at < NOW() - INTERVAL '30 minutes'
         AND id <> ALL($1::int[])`,
      [excludedIds]
    );
    await client.query(
      `UPDATE reminder_instances
       SET status = 'failed', lease_until = NULL,
           last_error = COALESCE(last_error, 'Webhook 投递失败，已达到最大尝试次数'),
           updated_at = NOW()
       WHERE status = 'processing' AND lease_until < NOW()
         AND attempts >= $2 AND id <> ALL($1::int[])`,
      [excludedIds, MAX_ATTEMPTS]
    );
    await client.query(
      `UPDATE reminder_instances
       SET status = 'pending', next_attempt_at = NOW(), lease_until = NULL, updated_at = NOW()
       WHERE status = 'processing' AND lease_until < NOW()
         AND attempts < $2 AND id <> ALL($1::int[])`,
      [excludedIds, MAX_ATTEMPTS]
    );

    const claimed = [];
    const reviewGroups = await client.query(
      `SELECT i.parent_id, i.child_id, i.speaker_target, i.kind,
              r.quiet_start, r.quiet_end, MIN(i.next_attempt_at) AS oldest_due
       FROM reminder_instances i
       JOIN reminder_rules r ON r.id = i.rule_id
       WHERE i.status = 'pending' AND i.next_attempt_at <= NOW()
         AND i.kind IN ('review', 'review_result') AND i.id <> ALL($1::int[])
       GROUP BY i.parent_id, i.child_id, i.speaker_target, i.kind, r.quiet_start, r.quiet_end
       HAVING MIN(i.next_attempt_at) <= NOW() - ($2::int * INTERVAL '1 millisecond')
       ORDER BY MIN(i.next_attempt_at) ASC`,
      [excludedIds, REVIEW_BATCH_WINDOW_MS]
    );

    for (const group of reviewGroups.rows) {
      const remaining = limit - claimed.length;
      if (remaining <= 0) break;
      const now = new Date();
      if (isQuietTime(getShanghaiClock(now), group.quiet_start, group.quiet_end)) {
        await client.query(
          `UPDATE reminder_instances i
           SET next_attempt_at = $5, updated_at = NOW()
           FROM reminder_rules r
           WHERE r.id = i.rule_id
             AND i.status = 'pending' AND i.next_attempt_at <= NOW()
             AND i.kind = $1 AND i.parent_id = $2 AND i.child_id = $3
             AND i.speaker_target = $4 AND i.id <> ALL($8::int[])
             AND r.quiet_start = $6 AND r.quiet_end = $7`,
          [
            group.kind,
            group.parent_id,
            group.child_id,
            group.speaker_target,
            nextQuietEnd(now, group.quiet_start, group.quiet_end),
            group.quiet_start,
            group.quiet_end,
            excludedIds,
          ]
        );
        continue;
      }
      const result = await client.query(
        `SELECT i.*, u.nickname AS child_name,
                CASE
                  WHEN i.dedupe_key LIKE 'review:task:%' THEN t.title
                  WHEN i.dedupe_key LIKE 'review:habit:%' THEN h.name
                  WHEN i.dedupe_key LIKE 'review_result:task:%' THEN t.title
                  WHEN i.dedupe_key LIKE 'review_result:habit:%' THEN h.name
                END AS source_name
         FROM reminder_instances i
         JOIN reminder_rules r ON r.id = i.rule_id
         JOIN users u ON u.id = i.child_id
         LEFT JOIN task_completions tc ON tc.id = i.source_id
         LEFT JOIN tasks t ON t.id = tc.task_id
         LEFT JOIN habit_checkins hc ON hc.id = i.source_id
         LEFT JOIN habits h ON h.id = hc.habit_id
         WHERE i.status = 'pending' AND i.next_attempt_at <= NOW()
           AND i.kind = $4 AND i.parent_id = $1 AND i.child_id = $2
           AND i.speaker_target = $3 AND i.id <> ALL($5::int[])
           AND r.quiet_start = $7 AND r.quiet_end = $8
         ORDER BY i.next_attempt_at ASC, i.id ASC
         LIMIT $6
         FOR UPDATE OF i SKIP LOCKED`,
        [
          group.parent_id,
          group.child_id,
          group.speaker_target,
          group.kind,
          excludedIds,
          remaining,
          group.quiet_start,
          group.quiet_end,
        ]
      );
      const batchKey = result.rows.find((item) => item.delivery_batch_key)?.delivery_batch_key || newBatchKey();
      for (const instance of result.rows) {
        const updated = await client.query(
          `UPDATE reminder_instances
           SET status = 'processing', attempts = attempts + 1,
               lease_until = NOW() + INTERVAL '2 minutes', next_attempt_at = NULL,
               delivery_batch_key = $2, updated_at = NOW()
           WHERE id = $1
           RETURNING *`,
          [instance.id, batchKey]
        );
        if (updated.rows[0]) {
          claimed.push({
            ...updated.rows[0],
            child_name: instance.child_name,
            source_name: instance.source_name,
          });
        }
      }
    }

    const remaining = limit - claimed.length;
    if (remaining > 0) {
      const result = await client.query(
        `SELECT * FROM reminder_instances
         WHERE status = 'pending' AND next_attempt_at <= NOW()
           AND kind NOT IN ('review', 'review_result') AND id <> ALL($2::int[])
         ORDER BY scheduled_at ASC
         LIMIT $1
         FOR UPDATE SKIP LOCKED`,
        [remaining, excludedIds]
      );
      for (const instance of result.rows) {
        const updated = await client.query(
          `UPDATE reminder_instances
           SET status = 'processing', attempts = attempts + 1,
               lease_until = NOW() + INTERVAL '2 minutes', next_attempt_at = NULL,
               updated_at = NOW()
           WHERE id = $1
           RETURNING *`,
          [instance.id]
        );
        if (updated.rows[0]) claimed.push(updated.rows[0]);
      }
    }

    await client.query('COMMIT');
    return claimed;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

const finishInstance = async (instance, outcome) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `INSERT INTO reminder_deliveries
         (instance_id, delivery_key, attempt_no, status, http_status, response_excerpt, error_message)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (instance_id, delivery_key, attempt_no) DO NOTHING`,
      [
        instance.id,
        outcome.deliveryKey || instance.delivery_key,
        instance.attempts,
        outcome.accepted ? 'accepted' : 'failed',
        outcome.httpStatus || null,
        outcome.responseExcerpt?.slice(0, 500) || null,
        outcome.error?.slice(0, 1000) || null,
      ]
    );

    if (outcome.accepted) {
      await client.query(
        `UPDATE reminder_instances
         SET status = 'accepted', accepted_at = NOW(), lease_until = NULL,
             last_error = NULL, updated_at = NOW()
         WHERE id = $1 AND status IN ('processing', 'cancelled') AND attempts = $2`,
        [instance.id, instance.attempts]
      );
    } else if (instance.attempts < MAX_ATTEMPTS) {
      const retryMinutes = RETRY_MINUTES[instance.attempts - 1];
      await client.query(
        `UPDATE reminder_instances
         SET status = 'pending', next_attempt_at = NOW() + $2 * INTERVAL '1 minute',
             lease_until = NULL, last_error = $3, updated_at = NOW()
         WHERE id = $1 AND status = 'processing' AND attempts = $4`,
        [instance.id, retryMinutes, outcome.error || 'Webhook 投递失败', instance.attempts]
      );
    } else {
      await client.query(
        `UPDATE reminder_instances
         SET status = 'failed', lease_until = NULL, last_error = $2, updated_at = NOW()
         WHERE id = $1 AND status = 'processing' AND attempts = $3`,
        [instance.id, outcome.error || 'Webhook 投递失败', instance.attempts]
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
};

export const buildReviewBatchMessage = (instances) => {
  if (instances.length === 1) return instances[0].message;
  const childName = instances[0].child_name || '孩子';
  const sourceNames = [...new Set(instances.map((item) => item.source_name).filter(Boolean))];
  if (!sourceNames.length) {
    return `${childName}有 ${instances.length} 条任务或习惯记录待审核，请及时审核`;
  }
  const sourceText = sourceNames.length > 5
    ? `${sourceNames.slice(0, 5).join('、')}等`
    : sourceNames.join('、');
  return `${childName}有 ${instances.length} 条记录待审核：${sourceText}，请及时审核`;
};

export const buildReviewResultBatchMessage = (instances) => {
  if (instances.length === 1) return instances[0].message;
  const childName = instances[0].child_name || '孩子';
  const approved = instances.filter((item) => item.review_status === 'approved');
  const rejected = instances.filter((item) => item.review_status === 'rejected').length;
  const summary = approved.length && rejected
    ? `${approved.length} 条通过，${rejected} 条未通过`
    : approved.length
      ? `${approved.length} 条审核通过`
      : rejected
        ? `${rejected} 条审核未通过`
        : '结果已更新';
  const pointsEarned = approved.reduce(
    (total, item) => total + (Number.isFinite(item.points_earned) ? item.points_earned : 0),
    0,
  );
  const balances = approved
    .map((item) => item.points_balance)
    .filter((value) => Number.isFinite(value));
  const pointsText = pointsEarned > 0 || balances.length
    ? `；本次一共获得 ${pointsEarned} 积分${balances.length ? `，总共剩余 ${Math.max(...balances)} 积分` : ''}`
    : '';
  return `${childName}有 ${instances.length} 条审核结果，${summary}${pointsText}，请查看详情`;
};

const isReviewBatch = (instance) => instance.kind === 'review' || instance.kind === 'review_result';

const groupInstancesForDelivery = (instances) => {
  const groups = new Map();
  for (const instance of instances) {
    const key = isReviewBatch(instance)
      ? instance.delivery_batch_key || instance.delivery_key
      : instance.delivery_key;
    const group = groups.get(key) || [];
    group.push(instance);
    groups.set(key, group);
  }
  return [...groups.values()];
};

export const processDueInstances = async (limit = 20) => {
  const config = webhookConfig();
  if (!config.enabled || !config.url) return { configured: false, processed: 0, accepted: 0, failed: 0 };

  await flushPendingOutcomes();
  const excludedIds = [...new Set([...pendingOutcomes.values()].map(({ instance }) => instance.id))];
  const instances = await claimDueInstances(limit, excludedIds);
  let accepted = 0;
  let failed = 0;

  for (const group of groupInstancesForDelivery(instances)) {
    const instance = group[0];
    const deliveryKey = isReviewBatch(instance)
      ? instance.delivery_batch_key || instance.delivery_key
      : instance.delivery_key;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), config.timeoutMs);
    let outcome;
    try {
      const response = await fetch(config.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(config.token ? { Authorization: `Bearer ${config.token}` } : {}),
        },
        body: JSON.stringify({
          action: 'miqi.reminder',
          reminder_id: instance.id,
          ...(group.length > 1 ? { reminder_ids: group.map((item) => item.id), reminder_count: group.length } : {}),
          delivery_key: deliveryKey,
          kind: instance.kind,
          child_id: instance.child_id,
          source_id: instance.source_id,
          ...(instance.kind === 'review_result' ? { review_status: instance.review_status } : {}),
          message: instance.kind === 'review'
            ? buildReviewBatchMessage(group)
            : instance.kind === 'review_result'
              ? buildReviewResultBatchMessage(group)
              : instance.message,
          target: instance.speaker_target,
          scheduled_at: instance.scheduled_at,
        }),
        signal: controller.signal,
      });
      const responseText = await response.text();
      outcome = response.ok
        ? { accepted: true, httpStatus: response.status, responseExcerpt: responseText, deliveryKey }
        : { accepted: false, httpStatus: response.status, error: `Webhook HTTP ${response.status}`, deliveryKey };
    } catch (err) {
      const cause = err.cause?.code || err.cause?.message;
      outcome = {
        accepted: false,
        error: err.name === 'AbortError'
          ? 'Webhook 请求超时'
          : `Webhook 请求失败: ${err.name}${cause ? ` (${cause})` : ''}`,
        deliveryKey,
      };
    } finally {
      clearTimeout(timeout);
    }

    if (outcome.accepted) accepted += group.length;
    else failed += group.length;
    for (const item of group) {
      await persistOutcome(item, outcome);
    }
  }

  return { configured: true, processed: instances.length, accepted, failed };
};

let timer = null;
let activeRun = null;

const runWorkerTick = async () => {
  await generateDailyInstances();
  return processDueInstances();
};

const runWorker = () => {
  if (activeRun) return activeRun;
  activeRun = runWorkerTick()
    .catch((err) => {
      console.error('[reminder] 调度执行失败:', err.message);
      return null;
    })
    .finally(() => {
      activeRun = null;
    });
  return activeRun;
};

export const startReminderWorker = () => {
  const config = webhookConfig();
  if (!config.enabled) {
    console.log('[reminder] 提醒调度未启用');
    return;
  }
  if (!config.url) {
    console.warn('[reminder] 已启用但未配置 REMINDER_WEBHOOK_URL，调度不会启动');
    return;
  }
  const intervalMs = positiveInt(process.env.REMINDER_POLL_INTERVAL_MS, 60000);
  void runWorker();
  timer = setInterval(() => void runWorker(), intervalMs);
  timer.unref();
  console.log(`[reminder] 调度已启动，每 ${intervalMs}ms 扫描一次`);
};

export const stopReminderWorker = async () => {
  if (timer) clearInterval(timer);
  timer = null;
  if (activeRun) await activeRun;
};

export default {
  zonedDateTimeToUtc,
  isQuietTime,
  runReminderHook,
  cancelSourceReminders,
  createReviewReminder,
  createReviewResultReminder,
  restoreSourceReminders,
  generateDailyInstances,
  processDueInstances,
  startReminderWorker,
  stopReminderWorker,
};

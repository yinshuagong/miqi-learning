import { pool } from '../config/database.js';
import { getReminderStatus, getRuleSpeakerTargets } from '../services/reminderService.js';
import { logAudit } from '../services/auditService.js';
import { ForbiddenError, NotFoundError, ValidationError } from '../middleware/errorHandler.js';

const assertChildAccess = async (client, parentId, childId) => {
  const result = await client.query(
    'SELECT id FROM parent_children WHERE parent_id = $1 AND child_id = $2',
    [parentId, childId]
  );
  if (result.rows.length === 0) {
    throw new ForbiddenError('该儿童不在您的绑定列表中', 'CHILD_NOT_BOUND');
  }
};

const assertSourceAccess = async (client, childId, kind, sourceId) => {
  if (kind !== 'task' && kind !== 'habit') return;
  const table = kind === 'task' ? 'tasks' : 'habits';
  const result = await client.query(
    `SELECT s.id FROM ${table} s
     WHERE s.id = $1 AND s.parent_id IN (
       SELECT pc.parent_id FROM parent_children pc WHERE pc.child_id = $2
     )`,
    [sourceId, childId]
  );
  if (result.rows.length === 0) {
    throw new ValidationError('来源不属于该儿童的家庭', 'INVALID_REMINDER_SOURCE');
  }
};

const dateOnly = (value) => {
  if (!value) return null;
  if (value instanceof Date) {
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  return String(value).slice(0, 10);
};

const serializeRule = (row) => row && ({
  ...row,
  speaker_targets: getRuleSpeakerTargets(row),
  starts_on: dateOnly(row.starts_on),
  ends_on: dateOnly(row.ends_on),
});

const serializeInstance = (row) => row && ({ ...row, business_date: dateOnly(row.business_date) });

const assertSingleReviewRule = async (client, rule, excludeId = null) => {
  if (rule.kind !== 'review' || !rule.enabled) return;
  const existing = await client.query(
    `SELECT id FROM reminder_rules
     WHERE child_id = $1 AND kind = 'review' AND enabled = TRUE
       AND ($2::int IS NULL OR id <> $2)
     LIMIT 1`,
    [rule.child_id, excludeId]
  );
  if (existing.rows.length > 0) {
    throw new ValidationError('同一孩子只能启用一条审核提醒，请先停用原规则', 'REVIEW_RULE_EXISTS');
  }
};

const normalizeReviewRuleError = (err) => (
  err.code === '23505' && err.constraint === 'uq_reminder_rules_review_child'
    ? new ValidationError('同一孩子只能启用一条审核提醒，请先停用原规则', 'REVIEW_RULE_EXISTS')
    : err
);

const isSpeakerTarget = (value) => (
  value === 'touchscreen' || value === 'play' || /^media_player\.[a-z0-9_]+$/.test(String(value))
);

const normalizeSpeakerTargets = (targets) => {
  if (!Array.isArray(targets) || targets.length === 0 || targets.length > 20) {
    throw new ValidationError('请选择 1-20 个播报设备', 'INVALID_SPEAKER_TARGETS');
  }
  const normalized = [...new Set(targets.map((target) => String(target).trim()).filter(Boolean))];
  if (!normalized.length || normalized.some((target) => !isSpeakerTarget(target))) {
    throw new ValidationError('音箱目标必须是 touchscreen、play 或 media_player.<entity>', 'INVALID_SPEAKER_TARGET');
  }
  return normalized;
};

const normalizeRule = (input, current = null) => {
  const value = { ...(current || {}), ...input };
  if (value.kind === 'task' || value.kind === 'habit') {
    if (!Number.isInteger(Number(value.source_id)) || Number(value.source_id) < 1) {
      throw new ValidationError('任务和习惯提醒必须指定来源', 'SOURCE_REQUIRED');
    }
    value.source_id = Number(value.source_id);
  } else {
    value.source_id = null;
  }
  value.time_of_day = value.time_of_day || '19:00';
  value.quiet_start = value.quiet_start || '23:00';
  value.quiet_end = value.quiet_end || '06:00';
  const defaultTarget = process.env.REMINDER_DEFAULT_TARGET || 'touchscreen';
  const targetInput = input.speaker_targets !== undefined
    ? input.speaker_targets
    : input.speaker_target !== undefined
      ? [input.speaker_target]
      : getRuleSpeakerTargets(current || { speaker_target: defaultTarget });
  value.speaker_targets = normalizeSpeakerTargets(targetInput);
  value.speaker_target = value.speaker_targets[0];
  value.days_of_week = Number(value.days_of_week ?? 127);
  value.delay_minutes = Number(value.delay_minutes ?? 0);
  value.starts_on = dateOnly(value.starts_on);
  value.ends_on = dateOnly(value.ends_on);
  if (value.starts_on && value.ends_on && value.ends_on < value.starts_on) {
    throw new ValidationError('结束日期不能早于开始日期', 'INVALID_DATE_RANGE');
  }
  return value;
};

const insertRule = async (client, parentId, rule) => {
  const result = await client.query(
    `INSERT INTO reminder_rules
       (parent_id, child_id, kind, source_id, title, message_template, time_of_day,
        days_of_week, delay_minutes, speaker_target, quiet_start, quiet_end,
        starts_on, ends_on, enabled, speaker_targets)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
     RETURNING *`,
    [
      parentId,
      rule.child_id,
      rule.kind,
      rule.source_id,
      rule.title,
      rule.message_template || null,
      rule.time_of_day,
      rule.days_of_week,
      rule.delay_minutes,
      rule.speaker_target,
      rule.quiet_start,
      rule.quiet_end,
      rule.starts_on,
      rule.ends_on,
      rule.enabled ?? true,
      rule.speaker_targets,
    ]
  );
  return serializeRule(result.rows[0]);
};

export const listRules = async (req, res, next) => {
  try {
    const { child_id } = req.query;
    const params = [req.user.id];
    let filter = '';
    if (child_id) {
      params.push(Number(child_id));
      filter = ' AND child_id = $2';
    }
    const result = await pool.query(
      `SELECT * FROM reminder_rules WHERE parent_id = $1${filter} ORDER BY created_at DESC, id DESC`,
      params
    );
    res.json({ success: true, data: { rules: result.rows.map(serializeRule) } });
  } catch (err) {
    next(err);
  }
};

export const createRule = async (req, res, next) => {
  const client = await pool.connect();
  try {
    const rule = normalizeRule(req.body);
    await assertChildAccess(client, req.user.id, rule.child_id);
    await assertSourceAccess(client, rule.child_id, rule.kind, rule.source_id);
    await assertSingleReviewRule(client, rule);
    const created = await insertRule(client, req.user.id, rule);
    await logAudit(req.user.id, req.user.nickname || req.user.username, 'create', 'reminder_rule', created.id, `创建${rule.kind}提醒「${rule.title}」`);
    res.status(201).json({ success: true, data: { rule: created } });
  } catch (err) {
    next(normalizeReviewRuleError(err));
  } finally {
    client.release();
  }
};

export const updateRule = async (req, res, next) => {
  const client = await pool.connect();
  try {
    const id = Number(req.params.id);
    await client.query('BEGIN');
    const current = await client.query(
      'SELECT * FROM reminder_rules WHERE id = $1 AND parent_id = $2 FOR UPDATE',
      [id, req.user.id]
    );
    if (current.rows.length === 0) throw new NotFoundError('提醒规则不存在');
    const rule = normalizeRule(req.body, current.rows[0]);
    await assertChildAccess(client, req.user.id, rule.child_id);
    await assertSourceAccess(client, rule.child_id, rule.kind, rule.source_id);
    await assertSingleReviewRule(client, rule, id);
    const result = await client.query(
      `UPDATE reminder_rules SET
         child_id = $2, kind = $3, source_id = $4, title = $5, message_template = $6,
         time_of_day = $7, days_of_week = $8, delay_minutes = $9, speaker_target = $10,
         quiet_start = $11, quiet_end = $12, starts_on = $13, ends_on = $14,
         enabled = $15, speaker_targets = $16, updated_at = NOW()
       WHERE id = $1 AND parent_id = $17
       RETURNING *`,
      [
        id,
        rule.child_id,
        rule.kind,
        rule.source_id,
        rule.title,
        rule.message_template || null,
        rule.time_of_day,
        rule.days_of_week,
        rule.delay_minutes,
        rule.speaker_target,
        rule.quiet_start,
        rule.quiet_end,
        rule.starts_on,
        rule.ends_on,
        rule.enabled ?? true,
        rule.speaker_targets,
        req.user.id,
      ]
    );
    await client.query(
      `UPDATE reminder_instances
       SET status = 'cancelled', lease_until = NULL, updated_at = NOW()
       WHERE rule_id = $1 AND status = 'pending'`,
      [id]
    );
    await client.query('COMMIT');
    await logAudit(req.user.id, req.user.nickname || req.user.username, 'update', 'reminder_rule', id, `更新提醒规则「${rule.title}」`);
    res.json({ success: true, data: { rule: serializeRule(result.rows[0]) } });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(normalizeReviewRuleError(err));
  } finally {
    client.release();
  }
};

export const deleteRule = async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const current = await pool.query('SELECT title FROM reminder_rules WHERE id = $1 AND parent_id = $2', [id, req.user.id]);
    if (current.rows.length === 0) throw new NotFoundError('提醒规则不存在');
    await pool.query('DELETE FROM reminder_rules WHERE id = $1 AND parent_id = $2', [id, req.user.id]);
    await logAudit(req.user.id, req.user.nickname || req.user.username, 'delete', 'reminder_rule', id, `删除提醒规则「${current.rows[0].title}」`);
    res.json({ success: true, data: { id } });
  } catch (err) {
    next(err);
  }
};

export const listInstances = async (req, res, next) => {
  try {
    const { child_id, kind, status, limit = '50' } = req.query;
    const params = [req.user.id];
    const filters = ['parent_id = $1'];
    if (child_id) {
      params.push(Number(child_id));
      filters.push(`child_id = $${params.length}`);
    }
    if (kind) {
      params.push(kind);
      filters.push(`kind = $${params.length}`);
    }
    if (status) {
      params.push(status);
      filters.push(`status = $${params.length}`);
    }
    params.push(Math.min(100, Math.max(1, parseInt(limit, 10) || 50)));
    const result = await pool.query(
      `SELECT * FROM reminder_instances
       WHERE ${filters.join(' AND ')}
       ORDER BY scheduled_at DESC, id DESC LIMIT $${params.length}`,
      params
    );
    res.json({ success: true, data: { instances: result.rows.map(serializeInstance) } });
  } catch (err) {
    next(err);
  }
};

export const getStatus = async (req, res, next) => {
  try {
    res.json({ success: true, data: getReminderStatus() });
  } catch (err) {
    next(err);
  }
};

export default { listRules, createRule, updateRule, deleteRule, listInstances, getStatus };

-- ----------------------------------------------------------------------------
-- 011_review_audit_trail.sql
-- 打卡/任务记录增加「审核人」与「审核时间」，并回填历史数据
--
-- 背景：一个孩子可被多个家长绑定（parent_children 多对多），
--       原先只记录 status，无法看出是哪位家长审核的。
-- ----------------------------------------------------------------------------

-- 1. 增加字段
ALTER TABLE task_completions
  ADD COLUMN IF NOT EXISTS reviewer_id INT REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMP;

ALTER TABLE habit_checkins
  ADD COLUMN IF NOT EXISTS reviewer_id INT REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMP;

CREATE INDEX IF NOT EXISTS idx_tc_reviewer ON task_completions (reviewer_id) WHERE reviewer_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_hc_reviewer ON habit_checkins (reviewer_id) WHERE reviewer_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 2. 回填历史审核人
--    数据来源：audit_logs（审核时已写入 actor_id / target_type / target_id）
--    target_type: review_task | review_habit；action: approve | reject | revert
--    取该记录最近一次同状态操作的 actor（避免撤销后重新审核导致取错）
-- ----------------------------------------------------------------------------

-- 任务：已通过
UPDATE task_completions tc
SET reviewer_id = al.actor_id, reviewed_at = al.created_at
FROM (
  SELECT DISTINCT ON (target_id) target_id, actor_id, created_at
  FROM audit_logs
  WHERE target_type = 'review_task' AND action = 'approve'
  ORDER BY target_id, created_at DESC
) al
WHERE tc.id = al.target_id
  AND tc.status = 'approved'
  AND tc.reviewer_id IS NULL;

-- 任务：已拒绝
UPDATE task_completions tc
SET reviewer_id = al.actor_id, reviewed_at = al.created_at
FROM (
  SELECT DISTINCT ON (target_id) target_id, actor_id, created_at
  FROM audit_logs
  WHERE target_type = 'review_task' AND action = 'reject'
  ORDER BY target_id, created_at DESC
) al
WHERE tc.id = al.target_id
  AND tc.status = 'rejected'
  AND tc.reviewer_id IS NULL;

-- 习惯：已通过
UPDATE habit_checkins hc
SET reviewer_id = al.actor_id, reviewed_at = al.created_at
FROM (
  SELECT DISTINCT ON (target_id) target_id, actor_id, created_at
  FROM audit_logs
  WHERE target_type = 'review_habit' AND action = 'approve'
  ORDER BY target_id, created_at DESC
) al
WHERE hc.id = al.target_id
  AND hc.status = 'approved'
  AND hc.reviewer_id IS NULL;

-- 习惯：已拒绝
UPDATE habit_checkins hc
SET reviewer_id = al.actor_id, reviewed_at = al.created_at
FROM (
  SELECT DISTINCT ON (target_id) target_id, actor_id, created_at
  FROM audit_logs
  WHERE target_type = 'review_habit' AND action = 'reject'
  ORDER BY target_id, created_at DESC
) al
WHERE hc.id = al.target_id
  AND hc.status = 'rejected'
  AND hc.reviewer_id IS NULL;

-- ----------------------------------------------------------------------------
-- 3. 说明
--    - 撤销审核（revert）时会把 reviewer_id / reviewed_at 清空，回到「待审核」
--    - 历史记录若在 audit_logs 中有对应操作，会被回填；否则保持 NULL，前端显示「—」
-- ----------------------------------------------------------------------------

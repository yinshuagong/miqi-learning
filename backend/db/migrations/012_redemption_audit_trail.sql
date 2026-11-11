-- ----------------------------------------------------------------------------
-- 012_redemption_audit_trail.sql
-- 兑换记录增加「审核人」与「审核时间」，并回填历史数据
--
-- 背景：与 011 同理，一个孩子可被多个家长绑定，
--       兑换记录原先只记录 status，无法看出是哪位家长审核/兑现的。
--       与打卡任务不同的是，兑换有四个状态变更动作：
--         pending → approved / rejected（审核）
--         approved → done / cancelled（兑现或取消）
--       四个动作都算「处理过」，统一记录处理人与处理时间。
-- ----------------------------------------------------------------------------

-- 1. 增加字段
ALTER TABLE reward_redemptions
  ADD COLUMN IF NOT EXISTS reviewer_id INT REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMP;

CREATE INDEX IF NOT EXISTS idx_rr_reviewer
  ON reward_redemptions (reviewer_id) WHERE reviewer_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 2. 回填历史审核人
--    数据来源：audit_logs（target_type = 'reward'；action: approve | reject）
--    取该记录最近一次同状态操作的 actor
--    注意：done / cancelled 在旧代码里没有写审计日志，无法回填，保持 NULL
-- ----------------------------------------------------------------------------

-- 已通过
UPDATE reward_redemptions rr
SET reviewer_id = al.actor_id, reviewed_at = al.created_at
FROM (
  SELECT DISTINCT ON (target_id) target_id, actor_id, created_at
  FROM audit_logs
  WHERE target_type = 'reward' AND action = 'approve'
  ORDER BY target_id, created_at DESC
) al
WHERE rr.id = al.target_id
  AND rr.status = 'approved'
  AND rr.reviewer_id IS NULL;

-- 已拒绝
UPDATE reward_redemptions rr
SET reviewer_id = al.actor_id, reviewed_at = al.created_at
FROM (
  SELECT DISTINCT ON (target_id) target_id, actor_id, created_at
  FROM audit_logs
  WHERE target_type = 'reward' AND action = 'reject'
  ORDER BY target_id, created_at DESC
) al
WHERE rr.id = al.target_id
  AND rr.status = 'rejected'
  AND rr.reviewer_id IS NULL;

-- ----------------------------------------------------------------------------
-- 3. 说明
--    - approved / rejected：审核人即做出审核决定的家长
--    - done / cancelled：审核人即标记兑现或取消的家长（reviewed_at 为操作时间）
--    - 旧数据中 done / cancelled 因无审计日志，reviewer_id 为 NULL，前端显示「—」
-- ----------------------------------------------------------------------------

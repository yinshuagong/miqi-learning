-- 兑换流水关联字段（审查报告 2026-12-15 P1 #9）
--
-- 背景：奖励兑换改审核制后，新申请在「拒绝/取消」时尚未扣分，只有审核制改造前
-- 已预扣分的旧记录才需要退回积分；旧代码用 point_ledger.description LIKE '兑换奖励: ' || 标题
-- 反查扣分流水，同名奖励/改名会错退或漏退。
--
-- 做法：point_ledger 增加 redemption_id（reward_redemptions.id）：
--   - 审核通过扣分时写入（deductPoints 第 6 参）
--   - 拒绝/取消退回时的 revert 流水也写入，用于防重复退
--   - 旧记录该列为 NULL，拒绝/取消时保留 LIKE 兜底（仅限 NULL 行）
ALTER TABLE point_ledger ADD COLUMN IF NOT EXISTS redemption_id INT;

CREATE INDEX IF NOT EXISTS idx_point_ledger_redemption
    ON point_ledger (redemption_id)
    WHERE redemption_id IS NOT NULL;

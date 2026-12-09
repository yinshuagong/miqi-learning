-- 习惯打卡与宠物经验联动
-- 家长审核通过习惯打卡时，除了发放积分，同时给孩子的九尾狐加经验。
-- pet_exp_earned 记录本次审核实际发放的经验快照：
--   - 撤销审核时按快照精确扣回，避免「通过 → 撤销 → 再通过」反复刷经验
--   - 本迁移之前已通过的记录保持 0，撤销时不扣经验（当时本来也没发）
ALTER TABLE habit_checkins
    ADD COLUMN IF NOT EXISTS pet_exp_earned INT NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_hc_pet_exp
    ON habit_checkins (child_id) WHERE pet_exp_earned > 0;

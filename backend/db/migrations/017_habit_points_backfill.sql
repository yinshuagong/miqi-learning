-- 旧版已通过记录没有积分快照，撤销审核时按 habit_checkins.points_earned 扣回。
-- 用当前习惯积分补齐历史已通过记录，避免迁移后旧记录只能扣回 0。
UPDATE habit_checkins hc
SET points_earned = h.points,
    updated_at = NOW()
FROM habits h
WHERE h.id = hc.habit_id
  AND hc.status = 'approved'
  AND hc.points_earned = 0
  AND h.points > 0;

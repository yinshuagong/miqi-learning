ALTER TABLE reminder_instances
    ADD COLUMN IF NOT EXISTS points_earned INTEGER;

ALTER TABLE reminder_instances
    ADD COLUMN IF NOT EXISTS points_balance INTEGER;

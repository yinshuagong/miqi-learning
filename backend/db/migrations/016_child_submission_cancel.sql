-- 儿童可撤销自己的待审核任务/习惯记录；cancelled 记录保留用于审计。
ALTER TABLE task_completions
  ADD COLUMN IF NOT EXISTS status VARCHAR(10) NOT NULL DEFAULT 'approved';

ALTER TABLE habit_checkins
  ADD COLUMN IF NOT EXISTS status VARCHAR(10) NOT NULL DEFAULT 'approved',
  ADD COLUMN IF NOT EXISTS points_earned INT NOT NULL DEFAULT 0;

DO $$
DECLARE
  constraint_row RECORD;
BEGIN
  FOR constraint_row IN
    SELECT c.conname, c.conrelid
    FROM pg_constraint c
    WHERE c.contype = 'c'
      AND c.conrelid IN ('task_completions'::regclass, 'habit_checkins'::regclass)
      AND pg_get_constraintdef(c.oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I',
      constraint_row.conrelid::regclass, constraint_row.conname);
  END LOOP;
END $$;

ALTER TABLE task_completions
  ADD CONSTRAINT task_completions_status_check
  CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled'));

ALTER TABLE habit_checkins
  ADD CONSTRAINT habit_checkins_status_check
  CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled'));

CREATE INDEX IF NOT EXISTS idx_tc_child_date_status
  ON task_completions (child_id, completed_date, status);

CREATE INDEX IF NOT EXISTS idx_hc_child_date_status
  ON habit_checkins (child_id, checkin_date, status);

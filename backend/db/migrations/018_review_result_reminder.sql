ALTER TABLE reminder_instances
    ADD COLUMN IF NOT EXISTS review_status VARCHAR(10);

DO $$
DECLARE
    constraint_row RECORD;
BEGIN
    FOR constraint_row IN
        SELECT c.conname, c.conrelid
        FROM pg_constraint c
        WHERE c.contype = 'c'
          AND c.conrelid = 'reminder_instances'::regclass
          AND pg_get_constraintdef(c.oid) ILIKE '%kind%'
    LOOP
        EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I',
            constraint_row.conrelid::regclass, constraint_row.conname);
    END LOOP;
END $$;

ALTER TABLE reminder_instances
    ADD CONSTRAINT reminder_instances_kind_check
    CHECK (kind IN ('task', 'habit', 'review', 'review_result', 'custom'));

ALTER TABLE reminder_instances
    ADD CONSTRAINT reminder_instances_review_status_check
    CHECK (
        (kind = 'review_result' AND review_status IN ('approved', 'rejected'))
        OR (kind <> 'review_result' AND review_status IS NULL)
    );

DROP INDEX IF EXISTS idx_reminder_instances_review_batch;
CREATE INDEX idx_reminder_instances_review_batch
    ON reminder_instances (parent_id, child_id, speaker_target, kind, status)
    WHERE kind IN ('review', 'review_result') AND delivery_batch_key IS NOT NULL;

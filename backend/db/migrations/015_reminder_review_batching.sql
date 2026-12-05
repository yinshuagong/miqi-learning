ALTER TABLE reminder_instances
    ADD COLUMN IF NOT EXISTS delivery_batch_key VARCHAR(32);

CREATE INDEX IF NOT EXISTS idx_reminder_instances_review_batch
    ON reminder_instances (parent_id, child_id, speaker_target, status)
    WHERE kind = 'review' AND delivery_batch_key IS NOT NULL;

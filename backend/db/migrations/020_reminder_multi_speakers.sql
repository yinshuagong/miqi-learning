ALTER TABLE reminder_rules
    ADD COLUMN IF NOT EXISTS speaker_targets TEXT[];

UPDATE reminder_rules
SET speaker_targets = ARRAY[speaker_target]
WHERE speaker_targets IS NULL;

ALTER TABLE reminder_rules
    ALTER COLUMN speaker_targets SET DEFAULT ARRAY['touchscreen']::TEXT[];

ALTER TABLE reminder_rules
    ALTER COLUMN speaker_targets SET NOT NULL;

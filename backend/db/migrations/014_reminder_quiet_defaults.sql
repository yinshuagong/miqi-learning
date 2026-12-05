ALTER TABLE reminder_rules
    ALTER COLUMN quiet_start SET DEFAULT '23:00';

ALTER TABLE reminder_rules
    ALTER COLUMN quiet_end SET DEFAULT '06:00';

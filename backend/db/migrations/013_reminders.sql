CREATE TABLE IF NOT EXISTS reminder_rules (
    id                SERIAL PRIMARY KEY,
    parent_id         INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    child_id          INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind              VARCHAR(20) NOT NULL CHECK (kind IN ('task', 'habit', 'review', 'custom')),
    source_id         INT,
    title             VARCHAR(200) NOT NULL,
    message_template  TEXT,
    time_of_day       TIME NOT NULL DEFAULT '19:00',
    days_of_week      INT NOT NULL DEFAULT 127 CHECK (days_of_week BETWEEN 1 AND 127),
    delay_minutes     INT NOT NULL DEFAULT 0 CHECK (delay_minutes BETWEEN 0 AND 1440),
    speaker_target    VARCHAR(100) NOT NULL DEFAULT 'touchscreen',
    quiet_start       TIME NOT NULL DEFAULT '21:00',
    quiet_end         TIME NOT NULL DEFAULT '08:00',
    starts_on         DATE,
    ends_on           DATE,
    enabled           BOOLEAN NOT NULL DEFAULT TRUE,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reminder_rules_parent
    ON reminder_rules (parent_id, enabled, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reminder_rules_child_kind
    ON reminder_rules (child_id, kind, enabled);
CREATE INDEX IF NOT EXISTS idx_reminder_rules_source
    ON reminder_rules (kind, source_id) WHERE source_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_reminder_rules_review_child
    ON reminder_rules (child_id) WHERE kind = 'review' AND enabled = TRUE;

CREATE TABLE IF NOT EXISTS reminder_instances (
    id              SERIAL PRIMARY KEY,
    rule_id         INT NOT NULL REFERENCES reminder_rules(id) ON DELETE CASCADE,
    parent_id       INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    child_id        INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    kind            VARCHAR(20) NOT NULL CHECK (kind IN ('task', 'habit', 'review', 'custom')),
    source_id       INT,
    business_date   DATE NOT NULL,
    scheduled_at    TIMESTAMPTZ NOT NULL,
    status          VARCHAR(20) NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'processing', 'accepted', 'failed', 'skipped', 'cancelled')),
    message         TEXT NOT NULL,
    speaker_target  VARCHAR(100) NOT NULL DEFAULT 'touchscreen',
    dedupe_key      VARCHAR(220) NOT NULL UNIQUE,
    delivery_key    VARCHAR(32) NOT NULL DEFAULT md5(random()::text || clock_timestamp()::text),
    attempts        INT NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    next_attempt_at TIMESTAMPTZ,
    lease_until     TIMESTAMPTZ,
    last_error      TEXT,
    accepted_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reminder_instances_due
    ON reminder_instances (status, next_attempt_at, scheduled_at)
    WHERE status IN ('pending', 'processing');
CREATE INDEX IF NOT EXISTS idx_reminder_instances_parent
    ON reminder_instances (parent_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reminder_instances_source_date
    ON reminder_instances (child_id, kind, source_id, business_date);
CREATE INDEX IF NOT EXISTS idx_reminder_instances_lease
    ON reminder_instances (status, lease_until) WHERE status = 'processing';

CREATE TABLE IF NOT EXISTS reminder_deliveries (
    id              SERIAL PRIMARY KEY,
    instance_id     INT NOT NULL REFERENCES reminder_instances(id) ON DELETE CASCADE,
    delivery_key    VARCHAR(32) NOT NULL,
    attempt_no      INT NOT NULL CHECK (attempt_no > 0),
    status          VARCHAR(20) NOT NULL CHECK (status IN ('accepted', 'failed')),
    http_status     INT,
    response_excerpt TEXT,
    error_message   TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_reminder_deliveries_instance
    ON reminder_deliveries (instance_id, attempt_no DESC);

ALTER TABLE reminder_instances
    ADD COLUMN IF NOT EXISTS delivery_key VARCHAR(32);
UPDATE reminder_instances
SET delivery_key = md5(random()::text || clock_timestamp()::text)
WHERE delivery_key IS NULL;
ALTER TABLE reminder_instances
    ALTER COLUMN delivery_key SET DEFAULT md5(random()::text || clock_timestamp()::text),
    ALTER COLUMN delivery_key SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_reminder_instances_delivery_key
    ON reminder_instances (delivery_key);

ALTER TABLE reminder_deliveries
    ADD COLUMN IF NOT EXISTS delivery_key VARCHAR(32);
UPDATE reminder_deliveries d
SET delivery_key = i.delivery_key
FROM reminder_instances i
WHERE i.id = d.instance_id AND d.delivery_key IS NULL;
ALTER TABLE reminder_deliveries
    ALTER COLUMN delivery_key SET NOT NULL;
DROP INDEX IF EXISTS uq_reminder_deliveries_attempt;
CREATE UNIQUE INDEX uq_reminder_deliveries_attempt
    ON reminder_deliveries (instance_id, delivery_key, attempt_no);

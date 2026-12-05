ALTER TABLE tasks
    ADD COLUMN IF NOT EXISTS sort_order INT NOT NULL DEFAULT 0;

WITH ranked AS (
    SELECT id,
           ROW_NUMBER() OVER (PARTITION BY parent_id ORDER BY created_at DESC, id DESC)::int AS position
    FROM tasks
    WHERE sort_order = 0
)
UPDATE tasks t
SET sort_order = r.position
FROM ranked r
WHERE t.id = r.id;

CREATE TABLE IF NOT EXISTS checkin_item_orders (
    child_id    INT REFERENCES users(id) ON DELETE CASCADE,
    item_type   VARCHAR(10) NOT NULL CHECK (item_type IN ('task', 'habit')),
    item_id     INT NOT NULL,
    sort_order  INT NOT NULL DEFAULT 0,
    updated_at  TIMESTAMP DEFAULT NOW(),
    PRIMARY KEY (child_id, item_type, item_id)
);

CREATE INDEX IF NOT EXISTS idx_checkin_orders_child_type
    ON checkin_item_orders (child_id, item_type, sort_order);

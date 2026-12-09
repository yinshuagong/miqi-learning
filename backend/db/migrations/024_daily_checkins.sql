-- 每日签到
-- 孩子每天可签到一次，连续签到按 7 天一个循环递增奖励（5/10/15/20/25/30/40）。
-- 同一孩子同一天只允许一条记录，作为防重复签到的最终兜底。
CREATE TABLE IF NOT EXISTS daily_checkins (
    id             SERIAL PRIMARY KEY,
    child_id       INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    checkin_date   DATE NOT NULL DEFAULT CURRENT_DATE,
    streak_day     INT NOT NULL,                 -- 本次签到落在 7 天循环中的第几天（1-7）
    points_earned  INT NOT NULL DEFAULT 0,       -- 本次签到发放的积分快照
    pet_exp_earned INT NOT NULL DEFAULT 0,       -- 本次签到发放的宠物经验快照
    created_at     TIMESTAMP DEFAULT NOW(),
    UNIQUE (child_id, checkin_date)
);

CREATE INDEX IF NOT EXISTS idx_daily_checkins_child_date
    ON daily_checkins (child_id, checkin_date DESC);

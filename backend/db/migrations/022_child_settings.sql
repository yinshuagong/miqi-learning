-- 儿童学习设置（家长为孩子设置，孩子只读）
-- study_time_limit: 每日学习时长上限（分钟）
-- daily_goal:       每日答题目标（题），每日一练 hero 用它做进度
--
-- 背景：前端家长总览一直在调 PUT /api/reports/settings，但后端此前没有这个路由，
-- 设置既读不出来也存不进去。新增本表 + GET/PUT /api/reports/settings 补齐。
CREATE TABLE IF NOT EXISTS child_settings (
    child_id         INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    study_time_limit INT CHECK (study_time_limit IS NULL OR study_time_limit BETWEEN 1 AND 600),
    daily_goal       INT CHECK (daily_goal IS NULL OR daily_goal BETWEEN 1 AND 500),
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 米奇学习大闯关 - 数据库建表脚本
-- Database: PostgreSQL 16
-- 
-- 本脚本创建「米奇学习大闯关」应用所需的全部数据表，包含：
--   1. 用户与关系      (users, parent_children)
--   2. 科目与知识点    (subjects, topics)
--   3. 题库与答题记录  (questions, question_attempts, wrong_questions)
--   4. 学习任务        (tasks, task_completions)
--   5. 习惯打卡        (habits, habit_checkins)
--   6. 宠物系统        (pets, pet_items, pet_purchases)
--   7. 徽章系统        (badges, user_badges)
--   8. 学习报告        (learning_reports)
--   9. 系统设置        (system_settings)
--
-- 所有表均包含 created_at / updated_at 时间戳字段。
-- 表名与字段名统一使用 snake_case 命名规范。
-- ============================================================================

-- 扩展：uuid-ossp（提供 uuid 生成函数，供应用层按需使用）
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ----------------------------------------------------------------------------
-- 1. users - 家长和儿童账号
-- ----------------------------------------------------------------------------
CREATE TABLE users (
    id              SERIAL PRIMARY KEY,
    username        VARCHAR(50) UNIQUE NOT NULL,
    password_hash   VARCHAR(255) NOT NULL,
    role            VARCHAR(10) NOT NULL CHECK (role IN ('parent', 'child')),
    nickname        VARCHAR(50),
    avatar_color    VARCHAR(7) DEFAULT '#5DC7F5',
    grade_level     INT CHECK (grade_level BETWEEN 1 AND 6),
    points          INT DEFAULT 0,
    is_active       BOOLEAN DEFAULT true,
    -- 登录态版本号：JWT payload 带 tv 与之比对；密码重置时 +1，旧 token 立即失效（迁移 025）
    token_version   INT NOT NULL DEFAULT 0,
    created_at      TIMESTAMP DEFAULT NOW(),
    updated_at      TIMESTAMP DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 2. parent_children - 家长与儿童关系
-- ----------------------------------------------------------------------------
CREATE TABLE parent_children (
    id          SERIAL PRIMARY KEY,
    parent_id   INT REFERENCES users(id) ON DELETE CASCADE,
    child_id    INT REFERENCES users(id) ON DELETE CASCADE,
    created_at  TIMESTAMP DEFAULT NOW(),
    updated_at  TIMESTAMP DEFAULT NOW(),
    UNIQUE(parent_id, child_id)
);

-- ----------------------------------------------------------------------------
-- 3. subjects - 科目
-- ----------------------------------------------------------------------------
CREATE TABLE subjects (
    id          SERIAL PRIMARY KEY,
    name        VARCHAR(50) NOT NULL,
    icon        VARCHAR(100),
    sort_order  INT DEFAULT 0,
    created_at  TIMESTAMP DEFAULT NOW(),
    updated_at  TIMESTAMP DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 4. topics - 知识点
-- ----------------------------------------------------------------------------
CREATE TABLE topics (
    id           SERIAL PRIMARY KEY,
    subject_id   INT REFERENCES subjects(id) ON DELETE CASCADE,
    name         VARCHAR(100) NOT NULL,
    grade_level  INT CHECK (grade_level BETWEEN 1 AND 6),
    semester     INT CHECK (semester IN (1, 2)),   -- 1=上册 2=下册
    unit_no      INT,                               -- 单元序号（人教版教材）
    created_at   TIMESTAMP DEFAULT NOW(),
    updated_at   TIMESTAMP DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 5. questions - 题库
--    content: 题目结构 JSONB（如选择题 {question, options:[...]}）
--    answer:  正确答案 JSONB
-- ----------------------------------------------------------------------------
CREATE TABLE questions (
    id           SERIAL PRIMARY KEY,
    subject_id   INT REFERENCES subjects(id),
    topic_id     INT REFERENCES topics(id) ON DELETE SET NULL,
    grade_level  INT CHECK (grade_level BETWEEN 1 AND 6),
    difficulty   VARCHAR(10) CHECK (difficulty IN ('basic', 'challenge')),
    type         VARCHAR(20) NOT NULL CHECK (type IN ('single_choice', 'true_false', 'fill_blank', 'matching', 'reading', 'dictation', 'speaking')),
    content      JSONB NOT NULL,
    answer       JSONB NOT NULL,
    explanation  TEXT,
    points       INT DEFAULT 10,
    is_active    BOOLEAN DEFAULT true,
    created_at   TIMESTAMP DEFAULT NOW(),
    updated_at   TIMESTAMP DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 6. question_attempts - 答题记录
-- ----------------------------------------------------------------------------
CREATE TABLE question_attempts (
    id               SERIAL PRIMARY KEY,
    question_id      INT REFERENCES questions(id) ON DELETE CASCADE,
    child_id         INT REFERENCES users(id) ON DELETE CASCADE,
    submitted_answer JSONB,
    is_correct       BOOLEAN,
    attempted_at     TIMESTAMP DEFAULT NOW(),
    created_at       TIMESTAMP DEFAULT NOW(),
    updated_at       TIMESTAMP DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 7. wrong_questions - 错题记录
-- ----------------------------------------------------------------------------
CREATE TABLE wrong_questions (
    id                SERIAL PRIMARY KEY,
    question_id       INT REFERENCES questions(id) ON DELETE CASCADE,
    child_id          INT REFERENCES users(id) ON DELETE CASCADE,
    source            VARCHAR(10) DEFAULT 'auto' CHECK (source IN ('auto', 'manual')),
    error_date        DATE NOT NULL DEFAULT CURRENT_DATE,
    review_count      INT DEFAULT 0,
    next_review_date  DATE,
    is_mastered       BOOLEAN DEFAULT false,
    mastery_level     INT DEFAULT 0,
    created_at        TIMESTAMP DEFAULT NOW(),
    updated_at        TIMESTAMP DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 8. tasks - 学习任务
-- ----------------------------------------------------------------------------
CREATE TABLE tasks (
    id           SERIAL PRIMARY KEY,
    parent_id    INT REFERENCES users(id) ON DELETE CASCADE,
    title        VARCHAR(200) NOT NULL,
    description  TEXT,
    points       INT DEFAULT 5,
    repeat_type  VARCHAR(10) DEFAULT 'daily' CHECK (repeat_type IN ('daily', 'once')),
    category     VARCHAR(50) DEFAULT 'study',
    daily_limit  INT DEFAULT 3,
    sort_order   INT NOT NULL DEFAULT 0,
    scheduled_date DATE,  -- NULL=每日常规任务；非NULL=仅在该日期出现
    end_date     DATE,    -- 可选：每日任务的结束日期
    is_active    BOOLEAN DEFAULT true,
    created_at   TIMESTAMP DEFAULT NOW(),
    updated_at   TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_tasks_scheduled ON tasks (parent_id, scheduled_date);

-- ----------------------------------------------------------------------------
-- 9. task_completions - 任务完成记录
--    同一天允许多次完成，由控制器按 daily_limit 限制待审核/已通过数量
-- ----------------------------------------------------------------------------
CREATE TABLE task_completions (
    id             SERIAL PRIMARY KEY,
    task_id        INT REFERENCES tasks(id) ON DELETE CASCADE,
    child_id       INT REFERENCES users(id) ON DELETE CASCADE,
    completed_date DATE NOT NULL DEFAULT CURRENT_DATE,
    points_earned  INT NOT NULL,
    status         VARCHAR(10) DEFAULT 'approved' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
    reviewer_id    INT REFERENCES users(id) ON DELETE SET NULL,  -- 审核人（多家长共管时区分是谁审的）
    reviewed_at    TIMESTAMP,                                   -- 审核时间
    created_at     TIMESTAMP DEFAULT NOW(),
    updated_at     TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tc_child_date_status
    ON task_completions (child_id, completed_date, status);

-- 儿童个人打卡顺序：覆盖任务/习惯的默认 sort_order，多个孩子互不影响
CREATE TABLE checkin_item_orders (
    child_id    INT REFERENCES users(id) ON DELETE CASCADE,
    item_type   VARCHAR(10) NOT NULL CHECK (item_type IN ('task', 'habit')),
    item_id     INT NOT NULL,
    sort_order  INT NOT NULL DEFAULT 0,
    updated_at  TIMESTAMP DEFAULT NOW(),
    PRIMARY KEY (child_id, item_type, item_id)
);

CREATE INDEX IF NOT EXISTS idx_checkin_orders_child_type
    ON checkin_item_orders (child_id, item_type, sort_order);

-- ----------------------------------------------------------------------------
-- 10. habits - 习惯项目
-- ----------------------------------------------------------------------------
CREATE TABLE habits (
    id          SERIAL PRIMARY KEY,
    parent_id   INT REFERENCES users(id) ON DELETE CASCADE,
    name        VARCHAR(100) NOT NULL,
    category    VARCHAR(10) NOT NULL CHECK (category IN ('study', 'life', 'sport')),
    icon        VARCHAR(100),
    description TEXT,
    points      INT DEFAULT 10,
    daily_limit INT DEFAULT 3,
    sort_order  INT DEFAULT 0,
    is_active   BOOLEAN DEFAULT true,
    created_at  TIMESTAMP DEFAULT NOW(),
    updated_at  TIMESTAMP DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 11. habit_checkins - 习惯打卡记录
--    同一天允许多次打卡，由控制器按 daily_limit 限制待审核/已通过数量
-- ----------------------------------------------------------------------------
CREATE TABLE habit_checkins (
    id            SERIAL PRIMARY KEY,
    habit_id      INT REFERENCES habits(id) ON DELETE CASCADE,
    child_id      INT REFERENCES users(id) ON DELETE CASCADE,
    checkin_date  DATE NOT NULL DEFAULT CURRENT_DATE,
    status        VARCHAR(10) DEFAULT 'approved' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
    points_earned INT NOT NULL DEFAULT 0,
    pet_exp_earned INT NOT NULL DEFAULT 0,                     -- 审核通过时发放的宠物经验快照（撤销时扣回）
    reviewer_id   INT REFERENCES users(id) ON DELETE SET NULL,  -- 审核人
    reviewed_at   TIMESTAMP,                                   -- 审核时间
    created_at    TIMESTAMP DEFAULT NOW(),
    updated_at    TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_hc_child_date_status
    ON habit_checkins (child_id, checkin_date, status);

CREATE INDEX IF NOT EXISTS idx_hc_pet_exp
    ON habit_checkins (child_id) WHERE pet_exp_earned > 0;

-- ----------------------------------------------------------------------------
-- 11b. daily_checkins - 每日签到记录
--     同一孩子同一天只允许一条，连续签到按 7 天循环递增奖励
-- ----------------------------------------------------------------------------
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

-- ----------------------------------------------------------------------------
-- 12. pets - 宠物状态
--     child_id UNIQUE：一个儿童对应一只宠物
-- ----------------------------------------------------------------------------
CREATE TABLE pets (
    id                   SERIAL PRIMARY KEY,
    child_id             INT REFERENCES users(id) ON DELETE CASCADE UNIQUE,
    name                 VARCHAR(50) DEFAULT '小奇',
    level                INT DEFAULT 1,
    exp                  INT DEFAULT 0,
    hunger               INT DEFAULT 80 CHECK (hunger BETWEEN 0 AND 100),
    mood                 INT DEFAULT 80 CHECK (mood BETWEEN 0 AND 100),
    today_interactions   INT DEFAULT 0,
    last_interaction_date DATE DEFAULT CURRENT_DATE,
    last_updated         TIMESTAMP DEFAULT NOW(),
    created_at           TIMESTAMP DEFAULT NOW(),
    updated_at           TIMESTAMP DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 13. pet_items - 宠物商品
-- ----------------------------------------------------------------------------
CREATE TABLE pet_items (
    id          SERIAL PRIMARY KEY,
    name        VARCHAR(100) NOT NULL,
    type        VARCHAR(20) NOT NULL CHECK (type IN ('food', 'skin', 'accessory')),
    price       INT NOT NULL,
    description TEXT,
    min_level   INT DEFAULT 1,
    effect      JSONB,
    icon_color  VARCHAR(7),
    is_active   BOOLEAN DEFAULT true,
    created_at  TIMESTAMP DEFAULT NOW(),
    updated_at  TIMESTAMP DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 14. pet_purchases - 购买记录
-- ----------------------------------------------------------------------------
CREATE TABLE pet_purchases (
    id           SERIAL PRIMARY KEY,
    child_id     INT REFERENCES users(id) ON DELETE CASCADE,
    item_id      INT REFERENCES pet_items(id) ON DELETE CASCADE,
    is_equipped  BOOLEAN DEFAULT false,
    purchased_at TIMESTAMP DEFAULT NOW(),
    created_at   TIMESTAMP DEFAULT NOW(),
    updated_at   TIMESTAMP DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 15. badges - 徽章
-- ----------------------------------------------------------------------------
CREATE TABLE badges (
    id                SERIAL PRIMARY KEY,
    name              VARCHAR(100) NOT NULL,
    description       TEXT,
    icon              VARCHAR(100),
    requirement_type  VARCHAR(50) NOT NULL,
    requirement_value INT NOT NULL,
    points_reward     INT DEFAULT 20,
    parent_id         INT REFERENCES users(id) ON DELETE CASCADE,  -- NULL=系统预设，非NULL=家长自定义
    created_at        TIMESTAMP DEFAULT NOW(),
    updated_at        TIMESTAMP DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 16. user_badges - 用户徽章
--     UNIQUE(child_id, badge_id) 防止重复授予同一徽章
-- ----------------------------------------------------------------------------
CREATE TABLE user_badges (
    id        SERIAL PRIMARY KEY,
    child_id  INT REFERENCES users(id) ON DELETE CASCADE,
    badge_id  INT REFERENCES badges(id) ON DELETE CASCADE,
    earned_at TIMESTAMP DEFAULT NOW(),
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW(),
    UNIQUE(child_id, badge_id)
);

-- ----------------------------------------------------------------------------
-- 17. learning_reports - 学习报告
--     UNIQUE(child_id, report_date) 每天每儿童一份报告
-- ----------------------------------------------------------------------------
CREATE TABLE learning_reports (
    id                 SERIAL PRIMARY KEY,
    child_id           INT REFERENCES users(id) ON DELETE CASCADE,
    report_date        DATE NOT NULL,
    study_minutes      INT DEFAULT 0,
    questions_answered INT DEFAULT 0,
    correct_count      INT DEFAULT 0,
    points_earned      INT DEFAULT 0,
    tasks_completed    INT DEFAULT 0,
    habits_checked     INT DEFAULT 0,
    created_at         TIMESTAMP DEFAULT NOW(),
    updated_at         TIMESTAMP DEFAULT NOW(),
    UNIQUE(child_id, report_date)
);

-- ----------------------------------------------------------------------------
-- 18. system_settings - 系统设置
--     UNIQUE(parent_id, setting_key) 每个家长每个设置键唯一
-- ----------------------------------------------------------------------------
CREATE TABLE system_settings (
    id            SERIAL PRIMARY KEY,
    parent_id     INT REFERENCES users(id) ON DELETE CASCADE,
    setting_key   VARCHAR(100) NOT NULL,
    setting_value TEXT,
    created_at    TIMESTAMP DEFAULT NOW(),
    updated_at    TIMESTAMP DEFAULT NOW(),
    UNIQUE(parent_id, setting_key)
);

-- ============================================================================
-- 索引
-- ============================================================================
CREATE INDEX idx_questions_subject          ON questions(subject_id);
CREATE INDEX idx_questions_grade            ON questions(grade_level);
CREATE INDEX idx_wrong_questions_child      ON wrong_questions(child_id);
CREATE INDEX idx_wrong_questions_review     ON wrong_questions(next_review_date) WHERE is_mastered = false;
CREATE INDEX idx_task_completions_child     ON task_completions(child_id);
CREATE INDEX idx_habit_checkins_child       ON habit_checkins(child_id);
CREATE INDEX idx_question_attempts_child   ON question_attempts(child_id);

-- ----------------------------------------------------------------------------
-- 19. reward_items - 家长自定义积分兑换奖励
--    家长创建，儿童用积分兑换（如"兑换30分钟动画片"）
-- ----------------------------------------------------------------------------
CREATE TABLE reward_items (
    id          SERIAL PRIMARY KEY,
    parent_id   INT REFERENCES users(id) ON DELETE CASCADE,
    title       VARCHAR(100) NOT NULL,
    description TEXT,
    points      INT NOT NULL CHECK (points >= 1),
    icon        VARCHAR(10) DEFAULT '🎁',
    is_active   BOOLEAN DEFAULT true,
    created_at  TIMESTAMP DEFAULT NOW(),
    updated_at  TIMESTAMP DEFAULT NOW()
);

-- ----------------------------------------------------------------------------
-- 20. reward_redemptions - 兑换记录
--    status: pending(待审核) / approved(已通过,已扣积分) / rejected(已拒绝)
--            done(已兑现) / cancelled(已取消)
-- ----------------------------------------------------------------------------
CREATE TABLE reward_redemptions (
    id            SERIAL PRIMARY KEY,
    child_id      INT REFERENCES users(id) ON DELETE CASCADE,
    reward_id     INT REFERENCES reward_items(id) ON DELETE CASCADE,
    points_spent  INT NOT NULL,
    status        VARCHAR(10) DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'done', 'cancelled')),
    redeemed_at   TIMESTAMP DEFAULT NOW(),
    completed_at  TIMESTAMP,
    -- 处理人：审核（通过/拒绝）或兑现/取消的家长，多家长共管时用于区分
    reviewer_id   INT REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at   TIMESTAMP
);

CREATE INDEX idx_reward_redemptions_child ON reward_redemptions(child_id);
CREATE INDEX idx_reward_redemptions_status ON reward_redemptions(status);

-- ----------------------------------------------------------------------------
-- 25. point_ledger - 积分流水明细
--     记录每次积分变更（加分/扣分），支持积分明细查询
-- ----------------------------------------------------------------------------
CREATE TABLE point_ledger (
    id            SERIAL PRIMARY KEY,
    child_id      INT REFERENCES users(id) ON DELETE CASCADE,
    change_amount INT NOT NULL,
    balance_after INT NOT NULL,
    source_type   VARCHAR(30) DEFAULT 'other',
    description   VARCHAR(200),
    created_at    TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_point_ledger_child ON point_ledger(child_id, created_at DESC);

-- ----------------------------------------------------------------------------
-- 26. notifications - 应用内通知（家长审核提醒）
--     儿童提交任务/习惯打卡后，自动通知绑定家长
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS notifications (
    id         SERIAL PRIMARY KEY,
    parent_id  INT REFERENCES users(id) ON DELETE CASCADE,
    child_id   INT REFERENCES users(id) ON DELETE CASCADE,
    type       VARCHAR(20) NOT NULL DEFAULT 'review',
    content    VARCHAR(300) NOT NULL,
    related_id INT,
    is_read    BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_notif_parent_unread ON notifications (parent_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notif_child_unread ON notifications (child_id, is_read, created_at DESC);

-- ----------------------------------------------------------------------------
-- 27. audit_logs - 操作日志（记录哪个账户操作了什么：审核/习惯/任务增删改）
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_logs (
    id          SERIAL PRIMARY KEY,
    actor_id    INT NOT NULL,
    actor_name  VARCHAR(50),
    action      VARCHAR(20) NOT NULL,   -- create/update/delete/approve/reject/revert
    target_type VARCHAR(20) NOT NULL,   -- task/habit/review_task/review_habit
    target_id   INT,
    detail      VARCHAR(300),
    created_at  TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_audit_target ON audit_logs (target_type, target_id);

-- ----------------------------------------------------------------------------
-- 28. point_deductions - 积分扣除记录（家长直接扣除，可撤销）
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS point_deductions (
    id          SERIAL PRIMARY KEY,
    parent_id   INT NOT NULL,
    child_id    INT NOT NULL,
    points      INT NOT NULL CHECK (points > 0),
    reason      VARCHAR(200),
    status      VARCHAR(10) DEFAULT 'active',  -- active(已扣除) / reverted(已撤销)
    reverted_at TIMESTAMP,
    created_at  TIMESTAMP DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_point_deductions_child ON point_deductions (child_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_point_deductions_parent ON point_deductions (parent_id, created_at DESC);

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
    speaker_targets   TEXT[] NOT NULL DEFAULT ARRAY['touchscreen']::TEXT[],
    quiet_start       TIME NOT NULL DEFAULT '23:00',
    quiet_end         TIME NOT NULL DEFAULT '06:00',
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
    kind            VARCHAR(20) NOT NULL CHECK (kind IN ('task', 'habit', 'review', 'review_result', 'custom')),
    source_id       INT,
    business_date   DATE NOT NULL,
    scheduled_at    TIMESTAMPTZ NOT NULL,
    status          VARCHAR(20) NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'processing', 'accepted', 'failed', 'skipped', 'cancelled')),
    message         TEXT NOT NULL,
    speaker_target  VARCHAR(100) NOT NULL DEFAULT 'touchscreen',
    review_status   VARCHAR(10),
    points_earned   INTEGER,
    points_balance  INTEGER,
    dedupe_key      VARCHAR(220) NOT NULL UNIQUE,
    delivery_key    VARCHAR(32) NOT NULL DEFAULT md5(random()::text || clock_timestamp()::text),
    delivery_batch_key VARCHAR(32),
    attempts        INT NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    next_attempt_at TIMESTAMPTZ,
    lease_until     TIMESTAMPTZ,
    last_error      TEXT,
    accepted_at     TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT reminder_instances_review_status_check CHECK (
        (kind = 'review_result' AND review_status IN ('approved', 'rejected'))
        OR (kind <> 'review_result' AND review_status IS NULL)
    )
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
CREATE UNIQUE INDEX IF NOT EXISTS uq_reminder_instances_delivery_key
    ON reminder_instances (delivery_key);
CREATE INDEX IF NOT EXISTS idx_reminder_instances_review_batch
    ON reminder_instances (parent_id, child_id, speaker_target, kind, status)
    WHERE kind IN ('review', 'review_result') AND delivery_batch_key IS NOT NULL;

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
CREATE UNIQUE INDEX IF NOT EXISTS uq_reminder_deliveries_attempt
    ON reminder_deliveries (instance_id, delivery_key, attempt_no);

-- 儿童学习设置（家长为孩子设置，孩子只读）
-- 与迁移 022_child_settings.sql 保持一致
CREATE TABLE IF NOT EXISTS child_settings (
    child_id         INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    study_time_limit INT CHECK (study_time_limit IS NULL OR study_time_limit BETWEEN 1 AND 600),
    daily_goal       INT CHECK (daily_goal IS NULL OR daily_goal BETWEEN 1 AND 500),
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

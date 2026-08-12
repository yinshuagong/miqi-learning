-- ============================================================================
-- 008_account_bind.sql - 账户体系重构：个人注册 + 孩子绑定
-- 「米奇学习大闯关」
--
-- 1. users 表新增 bind_code 字段（孩子绑定码，6位）
-- 2. 为现有孩子账号生成绑定码
-- 3. 现有家长账号 parent_test 改名为 admin
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. users 表新增 bind_code 字段
-- ----------------------------------------------------------------------------
ALTER TABLE users ADD COLUMN IF NOT EXISTS bind_code VARCHAR(10);

-- ----------------------------------------------------------------------------
-- 2. 为现有孩子账号生成绑定码（随机6位大写字母数字，去除易混淆字符）
--    注意：子查询必须引用外层行（WHERE u.id = u.id）打破 PostgreSQL 常量缓存，
--    否则所有孩子会得到相同的绑定码
-- ----------------------------------------------------------------------------
UPDATE users u
SET bind_code = (
  SELECT string_agg(substr(chars, (random() * length(chars))::int + 1, 1), '')
  FROM (SELECT 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789' AS chars) c, generate_series(1, 6)
  WHERE u.id = u.id
)
WHERE role = 'child' AND (bind_code IS NULL OR bind_code = '');

-- ----------------------------------------------------------------------------
-- 3. 现有家长账号 parent_test 改名为 admin
--    先处理可能存在的 admin 冲突，再改名
-- ----------------------------------------------------------------------------
-- 若存在与 admin 冲突的账号则先改名冲突者
UPDATE users SET username = 'admin_old_' || id
WHERE username = 'admin' AND id <> (SELECT id FROM users WHERE username = 'parent_test' LIMIT 1);

UPDATE users SET username = 'admin'
WHERE username = 'parent_test';

-- ----------------------------------------------------------------------------
-- 4. 索引：绑定查询按 username 高频，已有 UNIQUE(username) 无需额外索引
-- ----------------------------------------------------------------------------

-- ============================================================================
-- 07_test_users.sql - 测试账号种子数据
-- 「米奇学习大闯关」测试用账号
--
-- 密码统一为 "123456"，bcrypt hash（cost=10）已预先计算：
--   $2b$10$N9qo8uLOickgx2ZMRZoMy.MrqJ7KZK.bSjUEqf5Q8qCj0JqKPJpCe
--
-- 账号结构（users.id 顺序）：
--   id=1  家长   admin        测试家长
--   id=2  儿童1  child1_test   小米奇  (grade 2, points 100, 绑定码 MQ2KX7)
--   id=3  儿童2  child2_test   小果果  (grade 4, points 50,  绑定码 GG9P4R)
--
-- 关系（parent_children）：
--   parent_id=1 ↔ child_id=2
--   parent_id=1 ↔ child_id=3
--
-- 宠物（pets）：为每个儿童创建一只宠物
-- ============================================================================

-- 用户表（users）字段：id, username, password_hash, role, nickname, avatar_color, grade_level, points, is_active, bind_code
INSERT INTO users (id, username, password_hash, role, nickname, avatar_color, grade_level, points, is_active, bind_code) VALUES
    (1, 'admin', '$2b$10$N9qo8uLOickgx2ZMRZoMy.MrqJ7KZK.bSjUEqf5Q8qCj0JqKPJpCe', 'parent', '测试家长', '#5DC7F5', NULL, 0,   true, NULL),
    (2, 'child1_test', '$2b$10$N9qo8uLOickgx2ZMRZoMy.MrqJ7KZK.bSjUEqf5Q8qCj0JqKPJpCe', 'child',  '小米奇',   '#FF9800', 2,    100, true, 'MQ2KX7'),
    (3, 'child2_test', '$2b$10$N9qo8uLOickgx2ZMRZoMy.MrqJ7KZK.bSjUEqf5Q8qCj0JqKPJpCe', 'child',  '小果果',   '#E91E63', 4,    50,  true, 'GG9P4R');

-- 重置 users 序列
SELECT setval('users_id_seq', (SELECT MAX(id) FROM users));

-- ----------------------------------------------------------------------------
-- 家长-儿童关系（parent_children）
-- ----------------------------------------------------------------------------
INSERT INTO parent_children (parent_id, child_id) VALUES
    (1, 2),
    (1, 3);

-- ----------------------------------------------------------------------------
-- 宠物（pets）：为每个儿童创建一只宠物
-- pets 字段：child_id UNIQUE, name, level, exp, hunger, mood, today_interactions, last_interaction_date
-- ----------------------------------------------------------------------------
INSERT INTO pets (child_id, name, level, exp, hunger, mood, today_interactions, last_interaction_date) VALUES
    (2, '小奇', 3, 150, 75, 90, 0, CURRENT_DATE),
    (3, '小奇', 2, 80,  60, 85, 0, CURRENT_DATE);

-- 重置 pets 序列
SELECT setval('pets_id_seq', (SELECT MAX(id) FROM pets));

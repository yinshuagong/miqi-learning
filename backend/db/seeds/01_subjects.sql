-- ============================================================================
-- 01_subjects.sql - 科目种子数据
-- 「米奇学习大闯关」5 个科目
-- ============================================================================

-- 科目表（subjects）字段：id, name, icon, sort_order
INSERT INTO subjects (id, name, icon, sort_order) VALUES
    (1, '小学数学', 'math', 1),
    (2, '小学语文', 'chinese', 2),
    (3, '小学英语', 'english', 3),
    (4, '科学启蒙', 'science', 4),
    (5, '综合思维训练', 'thinking', 5);

-- 重置序列，避免后续插入冲突
SELECT setval('subjects_id_seq', (SELECT MAX(id) FROM subjects));

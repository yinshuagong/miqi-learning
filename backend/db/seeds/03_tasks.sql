-- ============================================================================
-- 03_tasks.sql - 预设学习任务种子数据
-- 「米奇学习大闯关」10 个预设任务（parent_id = 1，即测试家长账号）
-- 积分范围 5-20，repeat_type 大部分为 daily，课外阅读为 once
-- ============================================================================

-- 任务表（tasks）字段：id, parent_id, title, description, points, repeat_type, category, is_active
INSERT INTO tasks (id, parent_id, title, description, points, repeat_type, category, is_active) VALUES
    (1, 1, '语文阅读', '每天阅读语文课文或课外读物 15 分钟，培养语感。', 10, 'daily', 'study', true),
    (2, 1, '古诗词背诵', '背诵一首古诗词，体会诗词之美。', 10, 'daily', 'study', true),
    (3, 1, '英语口语跟读', '跟着音频朗读英语课文 10 分钟，练习发音。', 10, 'daily', 'study', true),
    (4, 1, '数学计算', '完成 20 道数学计算题，提升计算速度与准确率。', 10, 'daily', 'study', true),
    (5, 1, '课外阅读', '完成一本课外书的阅读（一次性任务）。', 20, 'once', 'study', true),
    (6, 1, '练字', '每天练习硬笔书法 15 分钟，书写工整。', 5, 'daily', 'study', true),
    (7, 1, '整理书桌', '学习结束后整理书桌，保持整洁。', 5, 'daily', 'life', true),
    (8, 1, '预习当天课程', '提前预习第二天要学的内容，带着问题去上课。', 10, 'daily', 'study', true),
    (9, 1, '复习当天内容', '回顾当天所学知识，巩固记忆。', 10, 'daily', 'study', true),
    (10, 1, '亲子阅读', '和家长一起阅读 20 分钟，分享读书心得。', 15, 'daily', 'life', true);

-- 重置序列
SELECT setval('tasks_id_seq', (SELECT MAX(id) FROM tasks));

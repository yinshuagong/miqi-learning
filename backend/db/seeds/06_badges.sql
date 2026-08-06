-- ============================================================================
-- 06_badges.sql - 徽章种子数据
-- 「米奇学习大闯关」成就徽章
-- requirement_type：达成条件的类型
-- requirement_value：达成条件的数值
-- points_reward：获得徽章时的积分奖励
-- ============================================================================

-- 徽章表（badges）字段：id, name, description, icon, requirement_type, requirement_value, points_reward
INSERT INTO badges (id, name, description, icon, requirement_type, requirement_value, points_reward) VALUES
    (1, '学习小达人',   '累计答题 50 道，迈出学习第一步。',           'star',       'questions_answered',      50,  20),
    (2, '百题斩',       '累计答题 100 道，题海战术初见成效。',         'sword',      'questions_answered',      100, 30),
    (3, '习惯养成者',   '连续打卡习惯 7 天，好习惯初养成。',           'seedling',   'habit_streak',            7,   20),
    (4, '坚持一周',     '连续打卡习惯 7 天，坚持就是胜利。',           'calendar',   'habit_streak',            7,   30),
    (5, '习惯大师',     '连续打卡习惯 30 天，自律达人！',              'trophy',     'habit_streak',            30,  50),
    (6, '任务小能手',   '累计完成 20 个学习任务，行动力满分。',         'checkmark',  'tasks_completed',         20,  20),
    (7, '错题克星',     '攻克 10 道错题，越挫越勇。',                  'shield',     'wrong_questions_mastered', 10, 20),
    (8, '满级狐狸',     '宠物达到 10 级，陪伴成长。',                  'crown',      'pet_level',               10,  100);

-- 重置序列
SELECT setval('badges_id_seq', (SELECT MAX(id) FROM badges));

-- 科目显示名统一为短名（审查报告 2026-12-15 P1 #7）
--
-- 背景：subjects 表存「小学数学 / 小学语文 / 小学英语 / 科学启蒙 / 综合思维训练」，
-- 而前端 4 个页面硬编码「数学 / 语文 / 英语 / 科学 / 常识」——报告里的薄弱知识点
-- 显示 DB 全名，页面卡片/下拉显示短名，id=5 甚至语义不同（综合思维训练 ≠ 常识）。
--
-- 决定（2026-12-18）：统一为短名并让前端改为从 GET /api/subjects 取名称，
-- 本迁移只改 DB 已有 5 行的 name；seeds/01_subjects.sql 同步更新（新库一致）。
-- 带旧名条件，幂等；不影响 topic / question 等以 subject_id 关联的数据。
UPDATE subjects SET name = '数学'     WHERE id = 1 AND name = '小学数学';
UPDATE subjects SET name = '语文'     WHERE id = 2 AND name = '小学语文';
UPDATE subjects SET name = '英语'     WHERE id = 3 AND name = '小学英语';
UPDATE subjects SET name = '科学'     WHERE id = 4 AND name = '科学启蒙';
UPDATE subjects SET name = '思维训练' WHERE id = 5 AND name = '综合思维训练';

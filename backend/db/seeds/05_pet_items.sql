-- ============================================================================
-- 05_pet_items.sql - 宠物商品种子数据
-- 「米奇学习大闯关」宠物商店商品
-- 类型：food（食物）/ skin（皮肤）/ accessory（饰品）
-- effect 为 JSONB 格式
-- ============================================================================

-- 宠物商品表（pet_items）字段：id, name, type, price, description, min_level, effect, icon_color, is_active
INSERT INTO pet_items (id, name, type, price, description, min_level, effect, icon_color, is_active) VALUES
    -- 食物（food）：恢复饱食度
    (1,  '普通狐果',   'food',  10,  '普通的狐狸果实，可恢复少量饱食度。', 1, '{"hunger": 20}'::jsonb,            '#8BC34A', true),
    (2,  '蘑菇汤',     'food',  20,  '热腾腾的蘑菇汤，恢复饱食度。',       1, '{"hunger": 40}'::jsonb,            '#A1887F', true),
    (3,  '蜂蜜蛋糕',   'food',  30,  '香甜的蜂蜜蛋糕，大幅恢复饱食度。',   1, '{"hunger": 60}'::jsonb,            '#FFD54F', true),
    (4,  '闪亮糖果',   'food',  50,  '闪闪发光的糖果，恢复饱食度并提升心情。', 1, '{"hunger": 80, "mood": 20}'::jsonb, '#E91E63', true),
    -- 皮肤（skin）：更换外观
    (5,  '蓝色皮肤',   'skin',  100, '清新的蓝色皮肤，清凉一夏。',         1, '{"skin": "blue"}'::jsonb,          '#2196F3', true),
    (6,  '紫色皮肤',   'skin',  200, '神秘的紫色皮肤，彰显个性。',         3, '{"skin": "purple"}'::jsonb,        '#9C27B0', true),
    (7,  '金色皮肤',   'skin',  500, '闪耀的金色皮肤，尊贵非凡。',         5, '{"skin": "gold"}'::jsonb,          '#FFC107', true),
    (8,  '彩虹皮肤',   'skin',  1000,'绚丽的彩虹皮肤，限量版！',           10, '{"skin": "rainbow"}'::jsonb,      '#FF5722', true),
    -- 饰品（accessory）：装扮配件
    (9,  '领结',       'accessory', 50,  '可爱的领结，绅士范儿十足。',     1, '{"accessory": "bowtie"}'::jsonb,   '#F44336', true),
    (10, '星星帽',     'accessory', 100, '带星星图案的帽子，萌萌哒。',     2, '{"accessory": "star_hat"}'::jsonb, '#3F51B5', true),
    (11, '披风',       'accessory', 200, '帅气的披风，化身小英雄。',       4, '{"accessory": "cape"}'::jsonb,     '#009688', true),
    (12, '王冠',       'accessory', 500, '华丽的王冠，王者之气。',         8, '{"accessory": "crown"}'::jsonb,    '#FFD700', true);

-- 重置序列
SELECT setval('pet_items_id_seq', (SELECT MAX(id) FROM pet_items));

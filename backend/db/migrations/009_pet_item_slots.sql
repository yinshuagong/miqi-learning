-- ============================================================================
-- 009_pet_item_slots.sql - 宠物装扮部位系统
--
-- 1. pet_items 新增 slot 字段（部位）：skin | head | neck | back | body
-- 2. 更新现有数据：皮肤→skin，领结→neck，星星帽/王冠→head，披风→back
-- 3. 同一部位互斥（如两顶帽子不能同时戴），不同部位可共存（帽+领结+披风）
-- ============================================================================

ALTER TABLE pet_items ADD COLUMN IF NOT EXISTS slot VARCHAR(10) NOT NULL DEFAULT 'body';

-- 按 type 映射默认部位
UPDATE pet_items SET slot = 'skin' WHERE type = 'skin' AND slot = 'body';
UPDATE pet_items SET slot = 'body' WHERE type = 'food' AND slot = 'body';

-- 按 effect 精细映射 accessory 部位
UPDATE pet_items SET slot = 'neck' WHERE effect->>'accessory' = 'bowtie';
UPDATE pet_items SET slot = 'head' WHERE effect->>'accessory' = 'star_hat';
UPDATE pet_items SET slot = 'head' WHERE effect->>'accessory' = 'crown';
UPDATE pet_items SET slot = 'back' WHERE effect->>'accessory' = 'cape';
UPDATE pet_items SET slot = 'head' WHERE effect->>'accessory' = 'hat';
UPDATE pet_items SET slot = 'head' WHERE effect->>'accessory' = 'glasses';
UPDATE pet_items SET slot = 'neck' WHERE effect->>'accessory' = 'scarf';

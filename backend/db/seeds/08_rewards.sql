-- 08_rewards.sql - 示例积分兑换奖励（家长默认配置）
-- 通过 git 推送保证 UTF-8 编码无损

INSERT INTO reward_items (parent_id, title, description, points, icon) VALUES
    (1, '看动画片30分钟', '完成作业后兑换，家长陪同观看', 50, '📺'),
    (1, '周末去游乐场', '攒够积分兑换一次家庭出游', 200, '🎡'),
    (1, '吃一次冰淇淋', '兑换后家长同意即可', 30, '🍦')
ON CONFLICT (id) DO NOTHING;

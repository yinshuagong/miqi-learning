-- ============================================================================
-- 02_questions.sql - 题库种子数据
-- 「米奇学习大闯关」题库示例题目
-- 覆盖 5 个科目，每个科目每年级至少 2 道基础题 + 部分挑战题
-- 题型：single_choice / true_false / fill_blank / matching / reading
-- 积分：basic=10, challenge=20
-- content 与 answer 使用 JSONB 格式
-- ============================================================================

-- 清空旧数据，避免重复插入（可选，开发期使用）
-- TRUNCATE questions RESTART IDENTITY CASCADE;

-- ----------------------------------------------------------------------------
-- 科目1：小学数学
-- ----------------------------------------------------------------------------
-- 一年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (1, NULL, 1, 'basic', 'single_choice',
        '{"question":"3 + 5 = ?","options":["6","7","8","9"]}'::jsonb,
        '"8"'::jsonb,
        '3 加 5 等于 8。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (1, NULL, 1, 'basic', 'fill_blank',
        '{"question":"10 - 4 = ___","blanks":1}'::jsonb,
        '["6"]'::jsonb,
        '10 减 4 等于 6。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (1, NULL, 1, 'challenge', 'single_choice',
        '{"question":"小红有 5 颗糖，小明比小红多 3 颗，小明有几颗糖？","options":["7","8","9","10"]}'::jsonb,
        '"8"'::jsonb,
        '5 + 3 = 8，小明有 8 颗糖。', 20);

-- 二年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (1, NULL, 2, 'basic', 'single_choice',
        '{"question":"6 × 7 = ?","options":["40","41","42","43"]}'::jsonb,
        '"42"'::jsonb,
        '6 乘 7 等于 42。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (1, NULL, 2, 'basic', 'true_false',
        '{"question":"24 ÷ 6 = 5"}'::jsonb,
        'false'::jsonb,
        '24 ÷ 6 = 4，不是 5。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (1, NULL, 2, 'challenge', 'fill_blank',
        '{"question":"一个正方形有 ___ 条边，___ 个角。","blanks":2}'::jsonb,
        '["4","4"]'::jsonb,
        '正方形有 4 条边、4 个角。', 20);

-- 三年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (1, NULL, 3, 'basic', 'single_choice',
        '{"question":"125 × 4 = ?","options":["400","450","500","550"]}'::jsonb,
        '"500"'::jsonb,
        '125 × 4 = 500。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (1, NULL, 3, 'basic', 'fill_blank',
        '{"question":"1 小时 = ___ 分钟","blanks":1}'::jsonb,
        '["60"]'::jsonb,
        '1 小时等于 60 分钟。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (1, NULL, 3, 'challenge', 'single_choice',
        '{"question":"一根绳子对折 3 次后，每段长 2 米，这根绳子原来长多少米？","options":["8","12","16","24"]}'::jsonb,
        '"16"'::jsonb,
        '对折 3 次分成 8 段，每段 2 米，全长 2 × 8 = 16 米。', 20);

-- 四年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (1, NULL, 4, 'basic', 'single_choice',
        '{"question":"0.5 + 0.25 = ?","options":["0.3","0.7","0.75","0.8"]}'::jsonb,
        '"0.75"'::jsonb,
        '0.5 + 0.25 = 0.75。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (1, NULL, 4, 'basic', 'true_false',
        '{"question":"所有的平行四边形都是长方形。"}'::jsonb,
        'false'::jsonb,
        '平行四边形不一定是长方形，长方形是特殊的平行四边形。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (1, NULL, 4, 'challenge', 'fill_blank',
        '{"question":"一个长方形长 8 厘米，宽 5 厘米，它的面积是 ___ 平方厘米。","blanks":1}'::jsonb,
        '["40"]'::jsonb,
        '面积 = 长 × 宽 = 8 × 5 = 40 平方厘米。', 20);

-- 五年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (1, NULL, 5, 'basic', 'single_choice',
        '{"question":"1/2 + 1/4 = ?","options":["2/6","3/4","1/6","2/4"]}'::jsonb,
        '"3/4"'::jsonb,
        '通分后 2/4 + 1/4 = 3/4。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (1, NULL, 5, 'basic', 'fill_blank',
        '{"question":"36 的因数有 ___ 个。","blanks":1}'::jsonb,
        '["9"]'::jsonb,
        '36 的因数为 1,2,3,4,6,9,12,18,36，共 9 个。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (1, NULL, 5, 'challenge', 'single_choice',
        '{"question":"一个分数分子扩大 2 倍，分母缩小 2 倍，分数值会怎样？","options":["扩大4倍","扩大2倍","不变","缩小2倍"]}'::jsonb,
        '"扩大4倍"'::jsonb,
        '分子扩大 2 倍、分母缩小 2 倍，分数值扩大 2×2=4 倍。', 20);

-- 六年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (1, NULL, 6, 'basic', 'single_choice',
        '{"question":"圆的周长公式是？","options":["πr","2πr","πr²","2πr²"]}'::jsonb,
        '"2πr"'::jsonb,
        '圆的周长 C = 2πr。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (1, NULL, 6, 'basic', 'true_false',
        '{"question":"圆的面积公式是 πr²。"}'::jsonb,
        'true'::jsonb,
        '圆的面积 S = πr²。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (1, NULL, 6, 'challenge', 'fill_blank',
        '{"question":"一个圆柱的底面半径是 2，高是 5，它的体积是 ___π。","blanks":1}'::jsonb,
        '["20"]'::jsonb,
        'V = πr²h = π×2²×5 = 20π。', 20);

-- ----------------------------------------------------------------------------
-- 科目2：小学语文
-- ----------------------------------------------------------------------------
-- 一年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (2, NULL, 1, 'basic', 'single_choice',
        '{"question":"\"天\"字共有几画？","options":["3","4","5","6"]}'::jsonb,
        '"4"'::jsonb,
        '"天"字共 4 画：横、横、撇、捺。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (2, NULL, 1, 'basic', 'fill_blank',
        '{"question":"\"上\"的反义词是 ___。","blanks":1}'::jsonb,
        '["下"]'::jsonb,
        '"上"与"下"是反义词。', 10);

-- 二年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (2, NULL, 2, 'basic', 'single_choice',
        '{"question":"\"春暖花开\"中\"暖\"的意思是？","options":["温暖","暖和","和煦","以上都是"]}'::jsonb,
        '"以上都是"'::jsonb,
        '"暖"在此处表示温暖、和煦的意思。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (2, NULL, 2, 'basic', 'true_false',
        '{"question":"「鸟」和「乌」是同一个字。"}'::jsonb,
        'false'::jsonb,
        '「鸟」和「乌」是不同的字，「鸟」多一点。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (2, NULL, 2, 'challenge', 'matching',
        '{"question":"把词语和意思连起来","left":["美丽","勇敢","聪明"],"right":["好看","胆大","机智"]}'::jsonb,
        '{"美丽":"好看","勇敢":"胆大","聪明":"机智"}'::jsonb,
        '词义对应：美丽-好看、勇敢-胆大、聪明-机智。', 20);

-- 三年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (2, NULL, 3, 'basic', 'single_choice',
        '{"question":"\"春风又绿江南岸\"的作者是？","options":["李白","王安石","杜甫","白居易"]}'::jsonb,
        '"王安石"'::jsonb,
        '出自王安石《泊船瓜洲》。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (2, NULL, 3, 'basic', 'fill_blank',
        '{"question":"\"床前明月光\"的下一句是 ___。","blanks":1}'::jsonb,
        '["疑是地上霜"]'::jsonb,
        '李白《静夜思》：床前明月光，疑是地上霜。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (2, NULL, 3, 'challenge', 'reading',
        '{"passage":"春天来了，小草从土里探出头来，树木长出新叶子，花儿也开了。小鸟在枝头唱歌，到处一片生机勃勃。","question":"文中没有提到哪种事物？","options":["小草","小鸟","蝴蝶","花儿"]}'::jsonb,
        '"蝴蝶"'::jsonb,
        '文中提到小草、树木、花儿、小鸟，没有提到蝴蝶。', 20);

-- 四年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (2, NULL, 4, 'basic', 'single_choice',
        '{"question":"\"欲穷千里目\"的下一句是？","options":["更上一层楼","黄河入海流","春风吹又生","举头望明月"]}'::jsonb,
        '"更上一层楼"'::jsonb,
        '出自王之涣《登鹳雀楼》：欲穷千里目，更上一层楼。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (2, NULL, 4, 'basic', 'true_false',
        '{"question":"\"锄禾日当午\"描写的是农民辛勤劳作的场景。"}'::jsonb,
        'true'::jsonb,
        '出自李绅《悯农》，描写烈日下农民锄禾的辛劳。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (2, NULL, 4, 'challenge', 'reading',
        '{"passage":"小马要过河，牛伯伯说水很浅，松鼠说水很深。小马不知该听谁的，回家问妈妈。妈妈说：你自己试试就知道了。小马一试，水不深也不浅。","question":"这个故事告诉我们什么道理？","options":["要听大人的话","要亲自去尝试","河水很危险","动物会说话"]}'::jsonb,
        '"要亲自去尝试"'::jsonb,
        '故事寓意：凡事要亲自实践才能得出结论。', 20);

-- 五年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (2, NULL, 5, 'basic', 'single_choice',
        '{"question":"\"但使龙城飞将在\"中的\"飞将\"指谁？","options":["李广","霍去病","岳飞","韩信"]}'::jsonb,
        '"李广"'::jsonb,
        '"飞将军"指汉代名将李广。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (2, NULL, 5, 'basic', 'fill_blank',
        '{"question":"\"落红不是无情物\"的作者是 ___。","blanks":1}'::jsonb,
        '["龚自珍"]'::jsonb,
        '出自龚自珍《己亥杂诗》。', 10);

-- 六年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (2, NULL, 6, 'basic', 'single_choice',
        '{"question":"《少年闰土》的作者是？","options":["老舍","鲁迅","巴金","冰心"]}'::jsonb,
        '"鲁迅"'::jsonb,
        '《少年闰土》节选自鲁迅小说《故乡》。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (2, NULL, 6, 'basic', 'true_false',
        '{"question":"\"四面楚歌\"讲的是项羽的故事。"}'::jsonb,
        'true'::jsonb,
        '"四面楚歌"典出项羽垓下之围。', 10);

-- ----------------------------------------------------------------------------
-- 科目3：小学英语
-- ----------------------------------------------------------------------------
-- 一年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (3, NULL, 1, 'basic', 'single_choice',
        '{"question":"What color is the sky?","options":["Red","Blue","Green","Yellow"]}'::jsonb,
        '"Blue"'::jsonb,
        '天空通常是蓝色的（Blue）。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (3, NULL, 1, 'basic', 'matching',
        '{"question":"Match the words","left":["cat","dog","bird"],"right":["猫","狗","鸟"]}'::jsonb,
        '{"cat":"猫","dog":"狗","bird":"鸟"}'::jsonb,
        'cat=猫、dog=狗、bird=鸟。', 10);

-- 二年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (3, NULL, 2, 'basic', 'single_choice',
        '{"question":"How many days are in a week?","options":["5","6","7","8"]}'::jsonb,
        '"7"'::jsonb,
        '一周有 7 天。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (3, NULL, 2, 'basic', 'true_false',
        '{"question":"\"Apple\" means 苹果 in Chinese."}'::jsonb,
        'true'::jsonb,
        'apple 即"苹果"。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (3, NULL, 2, 'challenge', 'fill_blank',
        '{"question":"The opposite of \"big\" is ___.","blanks":1}'::jsonb,
        '["small"]'::jsonb,
        'big 的反义词是 small。', 20);

-- 三年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (3, NULL, 3, 'basic', 'single_choice',
        '{"question":"Which is a fruit?","options":["book","apple","pen","desk"]}'::jsonb,
        '"apple"'::jsonb,
        'apple（苹果）是水果。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (3, NULL, 3, 'basic', 'fill_blank',
        '{"question":"I ___ a student. (am/is/are)","blanks":1}'::jsonb,
        '["am"]'::jsonb,
        '主语 I 搭配 am。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (3, NULL, 3, 'challenge', 'reading',
        '{"passage":"Tom gets up at 7:00 every morning. He has breakfast at 7:30. Then he goes to school by bus.","question":"How does Tom go to school?","options":["By car","By bus","By bike","On foot"]}'::jsonb,
        '"By bus"'::jsonb,
        '文中明确说"goes to school by bus"。', 20);

-- 四年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (3, NULL, 4, 'basic', 'single_choice',
        '{"question":"What do you say when you meet someone in the morning?","options":["Good night","Good morning","Goodbye","Sorry"]}'::jsonb,
        '"Good morning"'::jsonb,
        '早上见面说"Good morning"。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (3, NULL, 4, 'basic', 'true_false',
        '{"question":"\"She go to school every day.\" is grammatically correct."}'::jsonb,
        'false'::jsonb,
        '应为"She goes to school every day."，第三人称单数用 goes。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (3, NULL, 4, 'challenge', 'fill_blank',
        '{"question":"There ___ some milk in the glass. (is/are)","blanks":1}'::jsonb,
        '["is"]'::jsonb,
        'milk 是不可数名词，用 is。', 20);

-- 五年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (3, NULL, 5, 'basic', 'single_choice',
        '{"question":"Choose the correct spelling:","options":["recieve","receive","receeve","receve"]}'::jsonb,
        '"receive"'::jsonb,
        '正确拼写是 receive（"i 在 e 前，c 之后"例外）。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (3, NULL, 5, 'basic', 'fill_blank',
        '{"question":"The past tense of \"go\" is ___.","blanks":1}'::jsonb,
        '["went"]'::jsonb,
        'go 的过去式是 went。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (3, NULL, 5, 'challenge', 'reading',
        '{"passage":"Yesterday was Sunday. Mary went to the park with her friends. They played games and had a picnic. They were very happy.","question":"What did Mary do yesterday?","options":["Went to school","Went to the park","Stayed at home","Went shopping"]}'::jsonb,
        '"Went to the park"'::jsonb,
        '文中说"Mary went to the park with her friends"。', 20);

-- 六年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (3, NULL, 6, 'basic', 'single_choice',
        '{"question":"Which sentence is correct?","options":["He don''t like apples.","He doesn''t likes apples.","He doesn''t like apples.","He not like apples."]}'::jsonb,
        '"He doesn''t like apples."'::jsonb,
        '第三人称单数否定用 doesn''t + 动词原形。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (3, NULL, 6, 'basic', 'true_false',
        '{"question":"\"I have been to Beijing.\" means 我去过北京。"}'::jsonb,
        'true'::jsonb,
        'have been to 表示"去过（已回）"。', 10);

-- ----------------------------------------------------------------------------
-- 科目4：科学启蒙
-- ----------------------------------------------------------------------------
-- 一年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (4, NULL, 1, 'basic', 'single_choice',
        '{"question":"太阳从哪个方向升起？","options":["东","南","西","北"]}'::jsonb,
        '"东"'::jsonb,
        '太阳从东方升起。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (4, NULL, 1, 'basic', 'true_false',
        '{"question":"水可以变成冰。"}'::jsonb,
        'true'::jsonb,
        '水温降到 0°C 以下会结成冰。', 10);

-- 二年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (4, NULL, 2, 'basic', 'single_choice',
        '{"question":"一年有几个季节？","options":["2","3","4","5"]}'::jsonb,
        '"4"'::jsonb,
        '春、夏、秋、冬共 4 个季节。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (4, NULL, 2, 'basic', 'fill_blank',
        '{"question":"植物生长需要阳光、水分和 ___。","blanks":1}'::jsonb,
        '["空气"]'::jsonb,
        '植物生长需要阳光、水分和空气（还有土壤）。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (4, NULL, 2, 'challenge', 'matching',
        '{"question":"把现象和季节连起来","left":["桃花开","荷花开了","落叶","下雪"],"right":["春","夏","秋","冬"]}'::jsonb,
        '{"桃花开":"春","荷花开了":"夏","落叶":"秋","下雪":"冬"}'::jsonb,
        '春桃、夏荷、秋叶、冬雪。', 20);

-- 三年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (4, NULL, 3, 'basic', 'single_choice',
        '{"question":"下列哪种动物是哺乳动物？","options":["鱼","蛇","猫","青蛙"]}'::jsonb,
        '"猫"'::jsonb,
        '猫是哺乳动物。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (4, NULL, 3, 'basic', 'true_false',
        '{"question":"月亮自己会发光。"}'::jsonb,
        'false'::jsonb,
        '月亮反射太阳光，本身不发光。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (4, NULL, 3, 'challenge', 'single_choice',
        '{"question":"下列哪种材料不能被磁铁吸引？","options":["铁钉","铜钱","回形针","钢勺"]}'::jsonb,
        '"铜钱"'::jsonb,
        '磁铁能吸引铁、钢等，不能吸引铜。', 20);

-- 四年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (4, NULL, 4, 'basic', 'single_choice',
        '{"question":"声音是由什么产生的？","options":["光线","物体振动","温度","颜色"]}'::jsonb,
        '"物体振动"'::jsonb,
        '声音由物体振动产生。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (4, NULL, 4, 'basic', 'fill_blank',
        '{"question":"地球绕着 ___ 转，形成四季。","blanks":1}'::jsonb,
        '["太阳"]'::jsonb,
        '地球绕太阳公转形成四季。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (4, NULL, 4, 'challenge', 'reading',
        '{"passage":"植物通过光合作用制造养分。叶子中的叶绿素吸收阳光，把水和二氧化碳转化成养分和氧气。","question":"植物光合作用需要什么？","options":["阳光和二氧化碳","黑暗和氧气","水和牛奶","颜色和声音"]}'::jsonb,
        '"阳光和二氧化碳"'::jsonb,
        '光合作用需要阳光、水、二氧化碳。', 20);

-- 五年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (4, NULL, 5, 'basic', 'single_choice',
        '{"question":"人体进行气体交换的器官是？","options":["心脏","肺","胃","肝"]}'::jsonb,
        '"肺"'::jsonb,
        '肺是气体交换的主要器官。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (4, NULL, 5, 'basic', 'true_false',
        '{"question":"光在空气中沿直线传播。"}'::jsonb,
        'true'::jsonb,
        '光在同种均匀介质中沿直线传播。', 10);

-- 六年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (4, NULL, 6, 'basic', 'single_choice',
        '{"question":"下列哪种能源是可再生能源？","options":["煤","石油","太阳能","天然气"]}'::jsonb,
        '"太阳能"'::jsonb,
        '太阳能是可再生能源。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (4, NULL, 6, 'basic', 'fill_blank',
        '{"question":"电流的单位是 ___。","blanks":1}'::jsonb,
        '["安培"]'::jsonb,
        '电流单位是安培（A）。', 10);

-- ----------------------------------------------------------------------------
-- 科目5：综合思维训练
-- ----------------------------------------------------------------------------
-- 一年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (5, NULL, 1, 'basic', 'single_choice',
        '{"question":"下列哪个不属于水果？","options":["苹果","香蕉","白菜","橘子"]}'::jsonb,
        '"白菜"'::jsonb,
        '白菜是蔬菜，不是水果。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (5, NULL, 1, 'basic', 'matching',
        '{"question":"把物品和类别连起来","left":["苹果","小狗","汽车","书包"],"right":["水果","动物","交通工具","文具"]}'::jsonb,
        '{"苹果":"水果","小狗":"动物","汽车":"交通工具","书包":"文具"}'::jsonb,
        '分类对应关系。', 10);

-- 二年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (5, NULL, 2, 'basic', 'single_choice',
        '{"question":"1, 3, 5, 7, ___，横线上应填什么？","options":["8","9","10","11"]}'::jsonb,
        '"9"'::jsonb,
        '奇数数列，每次加 2，下一个是 9。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (5, NULL, 2, 'basic', 'true_false',
        '{"question":"所有的正方形都是长方形。"}'::jsonb,
        'true'::jsonb,
        '正方形是特殊的长方形（四角都是直角的平行四边形）。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (5, NULL, 2, 'challenge', 'single_choice',
        '{"question":"小明排队，他前面有 3 人，后面有 4 人，这队一共有几人？","options":["7","8","9","10"]}'::jsonb,
        '"8"'::jsonb,
        '3 + 1（小明自己）+ 4 = 8 人。', 20);

-- 三年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (5, NULL, 3, 'basic', 'single_choice',
        '{"question":"下列哪个图形的对称轴最多？","options":["长方形","正方形","圆","等边三角形"]}'::jsonb,
        '"圆"'::jsonb,
        '圆有无数条对称轴。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (5, NULL, 3, 'basic', 'fill_blank',
        '{"question":"2, 4, 8, 16, ___，横线上应填什么？","blanks":1}'::jsonb,
        '["32"]'::jsonb,
        '每个数是前一个的 2 倍，16×2=32。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (5, NULL, 3, 'challenge', 'reading',
        '{"passage":"小红、小明、小亮三人比身高。小红比小明高，小明比小亮高。","question":"谁最高？","options":["小红","小明","小亮","一样高"]}'::jsonb,
        '"小红"'::jsonb,
        '小红 > 小明 > 小亮，所以小红最高。', 20);

-- 四年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (5, NULL, 4, 'basic', 'single_choice',
        '{"question":"一只鸡 2 条腿，一只兔 4 条腿。鸡兔同笼，共 5 个头 16 条腿，有几只兔？","options":["2","3","4","5"]}'::jsonb,
        '"3"'::jsonb,
        '设兔 x 只，鸡 (5-x) 只：4x + 2(5-x) = 16，解得 x=3。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (5, NULL, 4, 'basic', 'true_false',
        '{"question":"如果一个三角形三个角都相等，那么它是等边三角形。"}'::jsonb,
        'true'::jsonb,
        '三内角相等则三边相等，即等边三角形。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (5, NULL, 4, 'challenge', 'fill_blank',
        '{"question":"一列数：1, 1, 2, 3, 5, 8, ___，横线上应填什么？（斐波那契数列）","blanks":1}'::jsonb,
        '["13"]'::jsonb,
        '斐波那契数列：每项等于前两项之和，5+8=13。', 20);

-- 五年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (5, NULL, 5, 'basic', 'single_choice',
        '{"question":"下列哪个不是质数？","options":["2","7","9","11"]}'::jsonb,
        '"9"'::jsonb,
        '9 = 3×3，是合数不是质数。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (5, NULL, 5, 'basic', 'fill_blank',
        '{"question":"一个数加上 5 后乘以 3 等于 30，这个数是 ___。","blanks":1}'::jsonb,
        '["5"]'::jsonb,
        '30 ÷ 3 = 10，10 - 5 = 5。', 10);

-- 六年级
INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (5, NULL, 6, 'basic', 'single_choice',
        '{"question":"下列哪个数既是 2 的倍数又是 3 的倍数？","options":["8","9","12","15"]}'::jsonb,
        '"12"'::jsonb,
        '12 能被 2 和 3 整除（12=2×6=3×4）。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (5, NULL, 6, 'basic', 'true_false',
        '{"question":"任何两个不同的质数都互质。"}'::jsonb,
        'true'::jsonb,
        '不同质数没有公共因数（除 1 外），所以互质。', 10);

INSERT INTO questions (subject_id, topic_id, grade_level, difficulty, type, content, answer, explanation, points)
VALUES (5, NULL, 6, 'challenge', 'single_choice',
        '{"question":"甲乙两人从两地相向而行，甲速 4km/h，乙速 6km/h，两地相距 20km，几小时后相遇？","options":["1","2","3","4"]}'::jsonb,
        '"2"'::jsonb,
        '相遇时间 = 距离 ÷ 速度和 = 20 ÷ (4+6) = 2 小时。', 20);

-- 重置序列
SELECT setval('questions_id_seq', (SELECT MAX(id) FROM questions));

// 题库控制器
// 处理题目查询、答题提交、自动判分、错题收集等业务逻辑
// 积分发放统一委托给 pointService，后端权威
//
// 设计要点：
//   1. 题目查询支持按学科/年级/难度筛选，random=true 时随机出题
//   2. 答题提交走数据库事务，保证「记录尝试 → 发放积分 → 收集错题」原子性
//   3. 防快速刷分：同一 child + question 在 10 秒内重复提交直接拒绝
//   4. 自动判分：根据题型差异化比对答案，fill_blank 不区分大小写/空格
//   5. 答错自动写入 wrong_questions 表，next_review_date 设为明天（间隔复习）

import { pool } from '../config/database.js';
import { awardPoints } from '../services/pointService.js';
import { unlockBadges } from '../services/badgeService.js';
import {
  NotFoundError,
  ValidationError,
  ForbiddenError,
} from '../middleware/errorHandler.js';

// 防重复提交时间窗口（秒）：同一儿童 + 同一题目在此时间内不可重复提交
const DUPLICATE_SUBMIT_WINDOW_SECONDS = 10;

// ============ 判分函数 ============

/**
 * 自动判分：根据题型将用户答案与正确答案比对
 *
 * 各题型比对规则：
 *   - single_choice / true_false / reading：直接比对值（宽松 == ，兼容字符串/数字）
 *   - fill_blank：按数组逐项比对，每项不区分大小写、trim 空格
 *   - matching：比对 JSON 对象的键值对（键忽略大小写，值宽松比对）
 *   - dictation / speaking：不参与自动判分，视为正确（需人工或外部评估）
 *
 * @param {string} questionType - 题目类型
 * @param {*} userAnswer - 用户提交的答案
 * @param {*} correctAnswer - 数据库中存储的正确答案（JSONB 已被 pg 自动解析）
 * @returns {boolean} 是否答对
 */
const checkAnswer = (questionType, userAnswer, correctAnswer, options = []) => {
  // 答案为空直接判错
  if (userAnswer === undefined || userAnswer === null || userAnswer === '') {
    return false;
  }

  // 将选项 label（A/B/C/D）或下标转换为选项文本，统一答案格式
  const optionTexts = Array.isArray(options)
    ? options.map((o) => (typeof o === 'object' && o !== null ? String(o.text ?? o.value ?? '') : String(o)))
    : [];

  const resolveOption = (val) => {
    if (typeof val === 'string' && /^[A-D]$/i.test(val)) {
      const idx = val.toUpperCase().charCodeAt(0) - 65;
      if (optionTexts[idx] !== undefined) return optionTexts[idx];
      return val;
    }
    if (typeof val === 'number' && optionTexts[val] !== undefined) return optionTexts[val];
    return String(val);
  };

  switch (questionType) {
    case 'single_choice':
    case 'true_false':
    case 'reading': {
      // 单选 / 判断 / 阅读理解：统一转为选项文本后比对
      // 兼容 answer 存 label（'B'）、下标（1）、选项文本（'4'）三种格式
      return resolveOption(userAnswer) === resolveOption(correctAnswer);
    }

    case 'fill_blank': {
      // 填空题：correctAnswer 为数组（多空时逐空对应；单空时可能是同义词列表）
      const correctArr = Array.isArray(correctAnswer) ? correctAnswer : [correctAnswer];
      const userArr = Array.isArray(userAnswer) ? userAnswer : [userAnswer];

      // 用户答案与标准答案数量一致 → 逐空严格比对
      if (userArr.length === correctArr.length) {
        return correctArr.every((correct, idx) => {
          const userItem = userArr[idx];
          if (userItem === undefined || userItem === null) return false;
          return String(userItem).trim().toLowerCase() === String(correct).trim().toLowerCase();
        });
      }

      // 数量不一致 → 宽容模式：用户每个答案匹配任一标准答案即算对
      // （覆盖单输入框答多空题、同义词列表等场景）
      return userArr.every((u) => {
        if (u === undefined || u === null || u === '') return false;
        return correctArr.some((c) =>
          String(u).trim().toLowerCase() === String(c).trim().toLowerCase()
        );
      });
    }

    case 'matching': {
      // 匹配题：correctAnswer 为对象 { 左侧: '右侧', ... }
      // 用户答案也应为对象，键值对均需匹配（键忽略大小写）
      if (typeof correctAnswer !== 'object' || correctAnswer === null) return false;
      if (typeof userAnswer !== 'object' || userAnswer === null || Array.isArray(userAnswer)) {
        return false;
      }

      const correctKeys = Object.keys(correctAnswer);
      const userKeys = Object.keys(userAnswer);

      // 键数量必须一致
      if (correctKeys.length !== userKeys.length) return false;

      return correctKeys.every((key) => {
        // 键忽略大小写匹配
        const matchedUserKey = userKeys.find(
          (uk) => uk.toLowerCase() === key.toLowerCase()
        );
        if (!matchedUserKey) return false;
        // 值宽松比对
        // eslint-disable-next-line eqeqeq
        return userAnswer[matchedUserKey] == correctAnswer[key];
      });
    }

    case 'dictation':
    case 'speaking': {
      // 听写 / 口语：无法自动判分，暂不判定，统一视为答对（避免阻断积分流程）
      // 后续可接入语音识别或人工评估
      return true;
    }

    default: {
      // 未知题型：保守判错，避免错误发放积分
      console.warn(`[questionController] 未知题型: ${questionType}，判为错误`);
      return false;
    }
  }
};

// ============ 获取题目列表 ============

/**
 * GET /api/questions — 获取题目列表
 *
 * 支持 query 参数筛选：
 *   - subject_id: 学科 ID（可选）
 *   - grade_level: 年级（可选，1-6）
 *   - difficulty: 难度 basic | challenge（可选）
 *   - limit: 返回条数，默认 10，最大 50
 *   - random: 是否随机出题，默认 true（true 用 ORDER BY RANDOM()，false 按 id 排序）
 *
 * 仅返回 is_active=true 的题目；content / answer 原样返回 JSONB
 *
 * 响应: { success: true, data: { questions: [...] } }
 */
export const getQuestions = async (req, res, next) => {
  try {
    // 解析查询参数
    const { subject_id, grade_level, difficulty, types, topic_id } = req.query;
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 200);
    const random = req.query.random === undefined ? true : req.query.random === 'true';

    // 动态构建 WHERE 条件与参数数组
    const conditions = ['is_active = true'];
    const values = [];
    let paramIndex = 1;

    if (subject_id !== undefined) {
      const sid = parseInt(subject_id, 10);
      if (Number.isNaN(sid)) {
        throw new ValidationError('subject_id 必须为整数', 'INVALID_SUBJECT_ID');
      }
      conditions.push(`subject_id = $${paramIndex}`);
      values.push(sid);
      paramIndex += 1;
    }

    if (grade_level !== undefined) {
      const gl = parseInt(grade_level, 10);
      if (Number.isNaN(gl) || gl < 1 || gl > 6) {
        throw new ValidationError('grade_level 必须为 1-6 的整数', 'INVALID_GRADE_LEVEL');
      }
      conditions.push(`grade_level = $${paramIndex}`);
      values.push(gl);
      paramIndex += 1;
    }

    // topic_id 参数：按单元筛选（人教版单元）
    if (topic_id !== undefined) {
      const tid = parseInt(topic_id, 10);
      if (Number.isNaN(tid) || tid <= 0) {
        throw new ValidationError('topic_id 必须为正整数', 'INVALID_TOPIC_ID');
      }
      conditions.push(`topic_id = $${paramIndex}`);
      values.push(tid);
      paramIndex += 1;
    }

    if (difficulty !== undefined) {
      if (!['basic', 'challenge'].includes(difficulty)) {
        throw new ValidationError('difficulty 必须为 basic 或 challenge', 'INVALID_DIFFICULTY');
      }
      conditions.push(`difficulty = $${paramIndex}`);
      values.push(difficulty);
      paramIndex += 1;
    }

    // types 参数：逗号分隔的题型白名单（如 single_choice,fill_blank,true_false）
    if (types !== undefined) {
      const typeList = String(types).split(',').map((t) => t.trim()).filter(Boolean);
      if (typeList.length === 0) {
        throw new ValidationError('types 不能为空', 'INVALID_TYPES');
      }
      conditions.push(`type = ANY($${paramIndex})`);
      values.push(typeList);
      paramIndex += 1;
    }

    // exclude_ids 参数：逗号分隔的题目 ID（换组时排除已答过的题，避免重复）
    if (req.query.exclude_ids !== undefined) {
      const ids = String(req.query.exclude_ids).split(',').map((v) => parseInt(v.trim(), 10)).filter((v) => Number.isInteger(v) && v > 0);
      if (ids.length > 0) {
        conditions.push(`NOT (id = ANY($${paramIndex}))`);
        values.push(ids);
        paramIndex += 1;
      }
    }

    // random=true 时随机排序，否则按 id 升序
    const orderBy = random ? 'ORDER BY RANDOM()' : 'ORDER BY id ASC';

    const sql = `
      SELECT
        id, subject_id, topic_id, grade_level, difficulty, type,
        content, answer, explanation, points, is_active, created_at, updated_at
      FROM questions
      WHERE ${conditions.join(' AND ')}
      ${orderBy}
      LIMIT $${paramIndex}
    `;
    values.push(limit);

    const result = await pool.query(sql, values);

    return res.json({
      success: true,
      data: {
        questions: result.rows,
      },
    });
  } catch (err) {
    next(err);
  }
};

// ============ 提交答案 ============

/**
 * POST /api/questions/:id/submit — 提交答案（仅儿童）
 *
 * body: { answer: <用户答案> }
 *
 * 事务流程：
 *   1. 查询题目，确认存在且 is_active=true（行锁）
 *   2. 防重复提交：查 question_attempts，同一 child + question 在 10 秒内已提交则拒绝
 *   3. 自动判分：调用 checkAnswer 比对答案
 *   4. 写入 question_attempts 记录
 *   5. 答对：调用 pointService.awardPoints 发放积分（从 questions.points 读取）
 *   6. 答错：自动写入 wrong_questions（source='auto'，next_review_date=明天）
 *   7. 提交事务
 *
 * 响应: { success: true, data: { is_correct, correct_answer, explanation, points_earned, total_points } }
 */
export const submitAnswer = async (req, res, next) => {
  const client = await pool.connect();

  try {
    const questionId = parseInt(req.params.id, 10);
    if (Number.isNaN(questionId) || questionId < 1) {
      throw new ValidationError('题目 ID 必须为正整数', 'INVALID_QUESTION_ID');
    }

    const childId = req.user.id;
    const { answer: userAnswer } = req.body;

    // body.answer 必须存在（允许 false / 0 等假值，故用 undefined/null 判断）
    if (userAnswer === undefined || userAnswer === null) {
      throw new ValidationError('答案不能为空', 'ANSWER_REQUIRED');
    }

    await client.query('BEGIN');

    // 1. 查询题目，确认存在且活跃（行锁）
    const questionResult = await client.query(
      `SELECT id, type, content, answer, explanation, points, is_active
       FROM questions
       WHERE id = $1
       FOR UPDATE`,
      [questionId]
    );

    if (questionResult.rows.length === 0) {
      throw new NotFoundError('题目不存在', 'QUESTION_NOT_FOUND');
    }

    const question = questionResult.rows[0];
    if (!question.is_active) {
      throw new ForbiddenError('该题目已停用，无法作答', 'QUESTION_INACTIVE');
    }

    // 2. 防重复提交：查最近 10 秒内是否已有提交记录
    const recentAttempt = await client.query(
      `SELECT id FROM question_attempts
       WHERE question_id = $1 AND child_id = $2
         AND attempted_at >= NOW() - INTERVAL '${DUPLICATE_SUBMIT_WINDOW_SECONDS} seconds'
       LIMIT 1`,
      [questionId, childId]
    );

    if (recentAttempt.rows.length > 0) {
      throw new ValidationError(
        `提交过于频繁，请 ${DUPLICATE_SUBMIT_WINDOW_SECONDS} 秒后再试`,
        'DUPLICATE_SUBMIT'
      );
    }

    // 3. 自动判分（传入选项列表，兼容答案存 label/下标/文本三种格式）
    const options = (question.content && (question.content.options || question.content.choices)) || [];
    const isCorrect = checkAnswer(question.type, userAnswer, question.answer, options);

    // 4. 写入答题记录（attempted_at 显式存本地时间字符串，避免依赖数据库时区导致日期错位）
    const now = new Date();
    const localNow = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
    await client.query(
      `INSERT INTO question_attempts (question_id, child_id, submitted_answer, is_correct, attempted_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [questionId, childId, JSON.stringify(userAnswer), isCorrect, localNow]
    );

    let pointsEarned = 0;
    let totalPoints = null;

    if (isCorrect) {
      // 5. 答对：不再发放积分（只记录正确率），查询当前总积分返回
      const pointsRes = await client.query(
        'SELECT points FROM users WHERE id = $1 AND role = $2',
        [childId, 'child']
      );
      totalPoints = pointsRes.rows.length > 0 ? pointsRes.rows[0].points : 0;
    } else {
      // 6. 答错：自动写入错题表（source='auto'，next_review_date=明天）
      // 若已有该题错题记录，则更新 error_date 并重置复习状态（避免重复堆积）
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      const tomorrowStr = tomorrow.toISOString().slice(0, 10);

      // 使用 UPSERT：若 (question_id, child_id, is_mastered=false) 已存在则更新
      // 这里采用先查后写的方式，确保逻辑清晰
      const existingWrong = await client.query(
        `SELECT id FROM wrong_questions
         WHERE question_id = $1 AND child_id = $2 AND is_mastered = false
         LIMIT 1`,
        [questionId, childId]
      );

      if (existingWrong.rows.length > 0) {
        // 已有未掌握的错题记录：更新错误日期、复习计划，重置掌握度
        await client.query(
          `UPDATE wrong_questions
           SET error_date = CURRENT_DATE,
               next_review_date = $3,
               review_count = review_count + 1,
               updated_at = NOW()
           WHERE id = $1 AND child_id = $2`,
          [existingWrong.rows[0].id, childId, tomorrowStr]
        );
      } else {
        // 新增错题记录
        await client.query(
          `INSERT INTO wrong_questions
             (question_id, child_id, source, error_date, next_review_date, is_mastered, mastery_level)
           VALUES ($1, $2, 'auto', CURRENT_DATE, $3, false, 0)`,
          [questionId, childId, tomorrowStr]
        );
      }

      // 答错时也返回当前总积分（不修改，仅查询）
      const pointsRes = await client.query(
        'SELECT points FROM users WHERE id = $1 AND role = $2',
        [childId, 'child']
      );
      totalPoints = pointsRes.rows.length > 0 ? pointsRes.rows[0].points : 0;
    }

    // 7. 累计答题数达标解锁「答题数量」类徽章（与答题记录同一事务，徽章奖励积分一并入账）
    const badges = await unlockBadges(client, childId, [{ type: 'questions_answered' }]);
    if (badges.total !== null) totalPoints = badges.total;
    pointsEarned += badges.points_earned;

    // 8. 提交事务
    await client.query('COMMIT');

    return res.json({
      success: true,
      data: {
        is_correct: isCorrect,
        correct_answer: question.answer,
        explanation: question.explanation,
        points_earned: pointsEarned,
        badge_points_earned: badges.points_earned,
        new_badges: badges.new_badges,
        total_points: totalPoints,
      },
    });
  } catch (err) {
    // 出错回滚
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
};

/**
 * 家长添加题目
 * body: { subject_id, grade_level, difficulty, type, content, answer, explanation?, points? }
 *   content: 按题型传对象（如单选 {question, options:[]}）
 *   answer:  按题型传（单选=选项文本 / 判断=布尔 / 填空=字符串数组）
 */
export const createQuestion = async (req, res, next) => {
  try {
    const {
      subject_id,
      grade_level,
      difficulty,
      type,
      content,
      answer,
      explanation = '',
      points,
    } = req.body;

    // 按题型组装 content JSONB（补全题型必需字段）
    let contentJson = content;
    if (type === 'single_choice') {
      contentJson = {
        question: content.question,
        options: Array.isArray(content.options) ? content.options : [],
      };
    } else if (type === 'true_false') {
      contentJson = { question: content.question };
    } else if (type === 'fill_blank') {
      contentJson = {
        question: content.question,
        blanks: Array.isArray(content.blanks) ? content.blanks : [1],
      };
    } else {
      contentJson = content;
    }

    // 答案 JSONB（string/array/boolean 均用 JSON.stringify 正确编码）
    const answerJson = JSON.stringify(answer);

    // 积分：basic=10 / challenge=20，可覆盖
    const finalPoints = points || (difficulty === 'challenge' ? 20 : 10);

    const result = await pool.query(
      `INSERT INTO questions (subject_id, grade_level, difficulty, type, content, answer, explanation, points)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [subject_id, grade_level, difficulty, type, contentJson, answerJson, explanation, finalPoints]
    );

    res.status(201).json({ success: true, data: result.rows[0] });
  } catch (err) {
    next(err);
  }
};

/**
 * 家长删除题目（软删，保留答题记录完整性）
 */
export const deleteQuestion = async (req, res, next) => {
  try {
    const questionId = parseInt(req.params.id, 10);
    const result = await pool.query(
      `UPDATE questions SET is_active = false, updated_at = NOW()
       WHERE id = $1 RETURNING id`,
      [questionId]
    );
    if (result.rows.length === 0) {
      throw new NotFoundError('题目不存在');
    }
    res.json({ success: true, data: { id: questionId, deleted: true } });
  } catch (err) {
    next(err);
  }
};

/**
 * 家长批量导入题目
 * body: { questions: [{ subject_id, grade_level, difficulty, type, content, answer, explanation? }, ...] }
 * 逐条校验：任一题失败不影响其他题（事务整体提交，失败题跳过并记录原因）
 */
export const importQuestions = async (req, res, next) => {
  const client = await pool.connect();
  try {
    const { questions } = req.body;
    if (!Array.isArray(questions) || questions.length === 0) {
      throw new ValidationError('questions 必须为非空数组', 'EMPTY_IMPORT');
    }
    if (questions.length > 500) {
      throw new ValidationError('单次最多导入 500 题', 'IMPORT_TOO_LARGE');
    }

    const SUBJECTS = new Set([1, 2, 3, 4, 5]);
    const DIFFS = new Set(['basic', 'challenge']);
    const TYPES = new Set(['single_choice', 'true_false', 'fill_blank']);

    const inserted = [];
    const failed = [];

    await client.query('BEGIN');
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      const lineNo = i + 1;
      const fail = (msg) => failed.push({ line: lineNo, reason: msg });

      // --- 基础校验 ---
      const subjectId = Number(q.subject_id);
      const gradeLevel = Number(q.grade_level);
      if (!SUBJECTS.has(subjectId)) { fail(`科目无效(${q.subject_id})`); continue; }
      if (!Number.isInteger(gradeLevel) || gradeLevel < 1 || gradeLevel > 6) { fail(`年级无效(${q.grade_level})`); continue; }
      if (!DIFFS.has(q.difficulty)) { fail(`难度无效(${q.difficulty})`); continue; }
      if (!TYPES.has(q.type)) { fail(`题型无效(${q.type})`); continue; }
      const content = q.content;
      const questionText = content && typeof content === 'object' ? String(content.question || '').trim() : '';
      if (!questionText) { fail('题干为空'); continue; }

      // --- 按题型校验组装 ---
      let contentJson;
      let answerJson;
      if (q.type === 'single_choice') {
        const options = Array.isArray(content.options) ? content.options.map((o) => String(o).trim()) : [];
        const validOptions = options.filter((o) => o);
        if (validOptions.length < 2) { fail('单选至少 2 个选项'); continue; }
        const answer = String(content.answer ?? q.answer ?? '').trim().toUpperCase();
        const labels = ['A', 'B', 'C', 'D', 'E', 'F'];
        if (!labels.includes(answer)) { fail(`答案无效(${answer})`); continue; }
        const answerIdx = labels.indexOf(answer);
        if (answerIdx >= validOptions.length) { fail(`答案超出选项范围(${answer})`); continue; }
        contentJson = { question: questionText, options: validOptions };
        answerJson = JSON.stringify(answer);
      } else if (q.type === 'true_false') {
        const answer = String(content.answer ?? q.answer ?? '').trim();
        if (answer !== 'true' && answer !== 'false' && answer !== '正确' && answer !== '错误' && answer !== '对' && answer !== '错') { fail(`答案无效(${answer})`); continue; }
        contentJson = { question: questionText };
        answerJson = JSON.stringify(answer === 'true' || answer === '正确' || answer === '对');
      } else {
        const answer = String(content.answer ?? q.answer ?? '').trim();
        if (!answer) { fail('填空答案为空'); continue; }
        contentJson = { question: questionText, blanks: [1] };
        answerJson = JSON.stringify([answer]);
      }

      const explanation = String(content.explanation ?? q.explanation ?? '').trim();
      const points = q.points || (q.difficulty === 'challenge' ? 20 : 10);

      try {
        const result = await client.query(
          `INSERT INTO questions (subject_id, grade_level, difficulty, type, content, answer, explanation, points)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
          [subjectId, gradeLevel, q.difficulty, q.type, contentJson, answerJson, explanation, points]
        );
        inserted.push(result.rows[0].id);
      } catch (dbErr) {
        await client.query('ROLLBACK');
        throw dbErr;
      }
    }

    await client.query('COMMIT');
    res.status(201).json({
      success: true,
      data: { inserted_count: inserted.length, failed_count: failed.length, failed },
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
  }
};

/**
 * GET /api/questions/topics — 单元列表（按科目/年级筛选，人教版教材单元）
 * query: subject_id?, grade_level?
 */
export const listTopics = async (req, res, next) => {
  try {
    const { subject_id, grade_level } = req.query;
    const conditions = [];
    const values = [];
    let p = 1;
    if (subject_id !== undefined) {
      conditions.push(`subject_id = $${p}`);
      values.push(parseInt(subject_id, 10));
      p += 1;
    }
    if (grade_level !== undefined) {
      conditions.push(`grade_level = $${p}`);
      values.push(parseInt(grade_level, 10));
      p += 1;
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await pool.query(
      `SELECT id, subject_id, grade_level, semester, unit_no, name
       FROM topics
       ${where}
       ORDER BY grade_level, semester, unit_no`,
      values
    );
    res.json({ success: true, data: { topics: result.rows } });
  } catch (err) {
    next(err);
  }
};

export default {
  getQuestions,
  listTopics,
  submitAnswer,
  createQuestion,
  deleteQuestion,
  importQuestions,
};

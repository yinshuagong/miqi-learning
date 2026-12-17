// 错题控制器
// 处理错题的增删改查、订正复习、掌握标记及 CSV 导出
// 复习调度委托给 ebbinghaus 服务，积分变更委托给 pointService

import { pool } from '../config/database.js';

/** 本地时区日期格式化（不能用 toISOString，UTC 会错位一天） */
const fmtLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
import { awardPoints } from '../services/pointService.js';
import { unlockBadges } from '../services/badgeService.js';
import {
  calculateNextReview,
  getDueReviews,
  isMastered,
  getMaxMasteryLevel,
} from '../services/ebbinghaus.js';
import {
  NotFoundError,
  ForbiddenError,
  ValidationError,
} from '../middleware/errorHandler.js';

// 掌握/订正奖励的积分
const REVIEW_REWARD_POINTS = 5;

/**
 * 判分工具：比较用户提交的答案与正确答案是否一致
 *
 * 支持的题目类型：
 *   - single_choice / matching: answer 为选项索引（数字）或数组
 *   - true_false: answer 为布尔值
 *   - fill_blank / dictation: answer 为字符串或字符串数组（逐项比较，忽略大小写和首尾空格）
 *   - reading / speaking: 不自动判分，视为正确（需人工确认）
 *
 * @param {*} submittedAnswer - 用户提交的答案
 * @param {*} correctAnswer - 数据库存储的正确答案
 * @param {string} type - 题目类型
 * @returns {boolean} 是否正确
 */
const checkAnswer = (submittedAnswer, correctAnswer, type, options = []) => {
  // 阅读和口语类型不自动判分，默认通过
  if (type === 'reading' || type === 'speaking') {
    return true;
  }

  // 单选：兼容答案存 label（'B'）/下标（1）/选项文本（'4'）三种格式
  if (type === 'single_choice') {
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
    return resolveOption(submittedAnswer) === resolveOption(correctAnswer);
  }

  // 布尔类型（判断题）
  if (typeof correctAnswer === 'boolean') {
    return submittedAnswer === correctAnswer;
  }

  // 字符串类型（填空、听写）：忽略大小写和首尾空格
  if (typeof correctAnswer === 'string') {
    return String(submittedAnswer).trim().toLowerCase() === correctAnswer.trim().toLowerCase();
  }

  // 数组类型（选择题索引、配对题）
  if (Array.isArray(correctAnswer)) {
    const submitted = Array.isArray(submittedAnswer) ? submittedAnswer : [submittedAnswer];
    if (submitted.length !== correctAnswer.length) {
      return false;
    }
    return submitted.every((val, idx) => {
      const correct = correctAnswer[idx];
      if (typeof correct === 'string') {
        return String(val).trim().toLowerCase() === correct.trim().toLowerCase();
      }
      return val === correct;
    });
  }

  // 数字或其他类型直接比较
  return submittedAnswer === correctAnswer;
};

/**
 * GET /api/wrong-questions — 获取错题列表
 *
 * query 参数:
 *   - subject_id: 按科目筛选（可选）
 *   - is_mastered: 是否已掌握，默认 false（只看未掌握）
 *   - due_only: 仅看到期复习的错题（可选）
 *
 * 权限：
 *   - 儿童: 只看自己的错题
 *   - 家长: 看所有绑定儿童的错题
 *
 * 响应: { success: true, data: { wrong_questions: [...] } }
 */
export const getWrongQuestions = async (req, res, next) => {
  try {
    const { role, id: userId } = req.user;
    const { subject_id, is_mastered, due_only, child_id } = req.query;

    // 默认只看未掌握的错题，显式传 true 时看已掌握的
    const showMastered = is_mastered === 'true' || is_mastered === true;

    // 动态构建 WHERE 条件和参数
    const conditions = [];
    const params = [];
    let paramIndex = 1;

    if (role === 'child') {
      // 儿童：只看自己的错题
      conditions.push(`wq.child_id = $${paramIndex}`);
      params.push(userId);
      paramIndex += 1;
    } else {
      // 家长：看所有绑定儿童的错题；传 child_id 时只看该儿童
      if (child_id !== undefined) {
        const cid = parseInt(child_id, 10);
        if (Number.isNaN(cid) || cid <= 0) {
          throw new ValidationError('child_id 必须为正整数', 'INVALID_CHILD_ID');
        }
        conditions.push(`wq.child_id = $${paramIndex}`);
        params.push(cid);
        paramIndex += 1;
      } else {
        conditions.push(`wq.child_id IN (
          SELECT child_id FROM parent_children WHERE parent_id = $${paramIndex}
        )`);
        params.push(userId);
        paramIndex += 1;
      }
    }

    // 按掌握状态筛选
    conditions.push(`wq.is_mastered = $${paramIndex}`);
    params.push(showMastered);
    paramIndex += 1;

    // 按科目筛选
    if (subject_id) {
      conditions.push(`q.subject_id = $${paramIndex}`);
      params.push(parseInt(subject_id, 10));
      paramIndex += 1;
    }

    // 仅看到期复习的错题
    if (due_only === 'true' || due_only === true) {
      conditions.push(`wq.next_review_date <= CURRENT_DATE`);
    }

    const sql = `
      SELECT
        wq.id,
        wq.question_id,
        wq.child_id,
        wq.source,
        wq.error_date,
        wq.review_count,
        wq.next_review_date,
        wq.is_mastered,
        wq.mastery_level,
        wq.created_at,
        wq.updated_at,
        q.content       AS question_content,
        q.answer        AS question_answer,
        q.explanation   AS question_explanation,
        q.type          AS question_type,
        q.difficulty    AS question_difficulty,
        q.grade_level   AS question_grade_level,
        q.subject_id    AS subject_id,
        q.topic_id      AS topic_id,
        s.name          AS subject_name,
        s.icon          AS subject_icon,
        u.nickname      AS child_nickname
      FROM wrong_questions wq
      INNER JOIN questions q ON q.id = wq.question_id
      LEFT JOIN subjects s ON s.id = q.subject_id
      LEFT JOIN users u ON u.id = wq.child_id
      WHERE ${conditions.join(' AND ')}
      ORDER BY wq.is_mastered ASC, wq.next_review_date ASC NULLS LAST, wq.error_date DESC
    `;

    const result = await pool.query(sql, params);

    return res.json({
      success: true,
      data: {
        wrong_questions: result.rows,
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/wrong-questions/stats — 错题统计
 *
 * 权限：
 *   - 儿童：统计自己的错题
 *   - 家长：默认统计所有绑定儿童的错题，可用 child_id 只看某一个孩子
 *
 * 返回：总体数量（总数/未掌握/已掌握/到期） + 按科目的分布
 */
export const getWrongQuestionStats = async (req, res, next) => {
  try {
    const { role, id: userId } = req.user;
    const { child_id } = req.query;

    const conditions = [];
    const params = [];

    if (role === 'child') {
      conditions.push('wq.child_id = $1');
      params.push(userId);
    } else if (child_id !== undefined) {
      const cid = parseInt(child_id, 10);
      if (Number.isNaN(cid) || cid <= 0) {
        throw new ValidationError('child_id 必须为正整数', 'INVALID_CHILD_ID');
      }
      const bind = await pool.query(
        'SELECT 1 FROM parent_children WHERE parent_id = $1 AND child_id = $2',
        [userId, cid]
      );
      if (bind.rows.length === 0) {
        throw new ForbiddenError('该儿童不在您的绑定列表中', 'CHILD_NOT_BOUND');
      }
      conditions.push('wq.child_id = $1');
      params.push(cid);
    } else {
      conditions.push(
        'wq.child_id IN (SELECT child_id FROM parent_children WHERE parent_id = $1)'
      );
      params.push(userId);
    }

    const where = conditions.join(' AND ');

    const summaryRes = await pool.query(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE wq.is_mastered)::int AS mastered,
         COUNT(*) FILTER (WHERE NOT wq.is_mastered)::int AS unmastered,
         COUNT(*) FILTER (WHERE NOT wq.is_mastered AND wq.next_review_date <= CURRENT_DATE)::int AS due
       FROM wrong_questions wq
       WHERE ${where}`,
      params
    );

    const subjectRes = await pool.query(
      `SELECT
         q.subject_id,
         COALESCE(s.name, '未分类') AS subject_name,
         s.icon AS subject_icon,
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE wq.is_mastered)::int AS mastered,
         COUNT(*) FILTER (WHERE NOT wq.is_mastered)::int AS unmastered
       FROM wrong_questions wq
       INNER JOIN questions q ON q.id = wq.question_id
       LEFT JOIN subjects s ON s.id = q.subject_id
       WHERE ${where}
       GROUP BY q.subject_id, s.name, s.icon
       ORDER BY total DESC, q.subject_id ASC`,
      params
    );

    const summary = summaryRes.rows[0] || {};
    const total = parseInt(summary.total, 10) || 0;
    const mastered = parseInt(summary.mastered, 10) || 0;
    const unmastered = parseInt(summary.unmastered, 10) || 0;
    const due = parseInt(summary.due, 10) || 0;

    return res.json({
      success: true,
      data: {
        stats: {
          total,
          mastered,
          unmastered,
          due,
          mastery_rate: total > 0 ? Math.round((mastered / total) * 100) : 0,
        },
        subjects: subjectRes.rows.map((row) => {
          const subjectTotal = parseInt(row.total, 10) || 0;
          return {
            subject_id: row.subject_id,
            name: row.subject_name,
            icon: row.subject_icon || '',
            total: subjectTotal,
            mastered: parseInt(row.mastered, 10) || 0,
            unmastered: parseInt(row.unmastered, 10) || 0,
            percent: total > 0 ? Math.round((subjectTotal / total) * 100) : 0,
          };
        }),
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/wrong-questions — 家长手动新增错题
 *
 * 两种模式：
 *   1. 已有题目: body = { child_id, question_id }
 *   2. 新建题目: body = { child_id, subject_id, content, answer, explanation? }
 *
 * 响应: { success: true, data: { wrong_question: {...} } }
 */
export const createWrongQuestion = async (req, res, next) => {
  const client = await pool.connect();

  try {
    const parentId = req.user.id;
    const { child_id, question_id, subject_id, content, answer, explanation } = req.body;

    // 校验家长与儿童的绑定关系
    const relationCheck = await client.query(
      'SELECT id FROM parent_children WHERE parent_id = $1 AND child_id = $2',
      [parentId, child_id]
    );

    if (relationCheck.rows.length === 0) {
      throw new ForbiddenError('该儿童不属于当前家长', 'CHILD_NOT_BELONGS_TO_PARENT');
    }

    await client.query('BEGIN');

    let finalQuestionId = question_id;

    if (question_id) {
      // 模式一：使用已有的题目 ID
      const questionCheck = await client.query(
        'SELECT id FROM questions WHERE id = $1',
        [question_id]
      );

      if (questionCheck.rows.length === 0) {
        throw new NotFoundError('题目不存在', 'QUESTION_NOT_FOUND');
      }
    } else {
      // 模式二：先创建新题目，再插入错题
      const questionResult = await client.query(
        `INSERT INTO questions (subject_id, type, content, answer, explanation)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [
          subject_id || null,
          'fill_blank', // 手动添加的错题默认为填空类型
          typeof content === 'string' ? JSON.parse(content) : content,
          typeof answer === 'string' ? JSON.parse(answer) : answer,
          explanation || null,
        ]
      );
      finalQuestionId = questionResult.rows[0].id;
    }

    // 检查是否已存在同一道错题（避免重复添加）
    const existing = await client.query(
      `SELECT id FROM wrong_questions
       WHERE question_id = $1 AND child_id = $2 AND is_mastered = false`,
      [finalQuestionId, child_id]
    );

    if (existing.rows.length > 0) {
      throw new ValidationError('该错题已存在且尚未掌握，请勿重复添加', 'WRONG_QUESTION_EXISTS');
    }

    // 插入错题记录，source 为 manual，next_review_date 为明天（第一次复习）
    const today = new Date();
    const firstReviewDate = new Date(today);
    firstReviewDate.setDate(firstReviewDate.getDate() + 1);

    const insertResult = await client.query(
      `INSERT INTO wrong_questions
         (question_id, child_id, source, error_date, review_count, next_review_date, is_mastered, mastery_level)
       VALUES ($1, $2, 'manual', CURRENT_DATE, 0, $3, false, 0)
       RETURNING *`,
      [finalQuestionId, child_id, fmtLocal(firstReviewDate)]
    );

    await client.query('COMMIT');

    return res.status(201).json({
      success: true,
      data: {
        wrong_question: insertResult.rows[0],
      },
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
};

/**
 * PUT /api/wrong-questions/:id/mastered — 标记错题已掌握（仅儿童）
 *
 * 逻辑：
 *   1. 验证错题存在且属于当前儿童
 *   2. 设置 is_mastered=true, mastery_level=最高（6）
 *   3. 调用 pointService.awardPoints 奖励 5 积分
 *
 * 响应: { success: true, data: { message, points_earned, total_points } }
 */
export const markMastered = async (req, res, next) => {
  const client = await pool.connect();

  try {
    const wrongQuestionId = parseInt(req.params.id, 10);
    if (Number.isNaN(wrongQuestionId)) {
      throw new ValidationError('错题 ID 必须为数字', 'INVALID_WRONG_QUESTION_ID');
    }

    const childId = req.user.id;

    await client.query('BEGIN');

    // 查错题并验证归属（行锁防止并发）
    const wqResult = await client.query(
      'SELECT * FROM wrong_questions WHERE id = $1 FOR UPDATE',
      [wrongQuestionId]
    );

    if (wqResult.rows.length === 0) {
      throw new NotFoundError('错题不存在', 'WRONG_QUESTION_NOT_FOUND');
    }

    const wrongQuestion = wqResult.rows[0];

    if (wrongQuestion.child_id !== childId) {
      throw new ForbiddenError('无权操作他人的错题', 'WRONG_QUESTION_NOT_YOURS');
    }

    // 已掌握的错题不重复奖励
    if (wrongQuestion.is_mastered) {
      throw new ValidationError('该错题已标记为掌握', 'ALREADY_MASTERED');
    }

    // 更新为已掌握，掌握等级设为最高（不发放积分）
    await client.query(
      `UPDATE wrong_questions
       SET is_mastered = true, mastery_level = $1, next_review_date = NULL, updated_at = NOW()
       WHERE id = $2`,
      [getMaxMasteryLevel(), wrongQuestionId]
    );

    // 手动标记掌握同样计入「错题攻克」徽章
    const badges = await unlockBadges(client, childId, [{ type: 'wrong_questions_mastered' }]);

    await client.query('COMMIT');

    return res.json({
      success: true,
      data: {
        message: '恭喜！该错题已标记为掌握',
        points_earned: badges.points_earned,
        badge_points_earned: badges.points_earned,
        new_badges: badges.new_badges,
        total_points: badges.total,
      },
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
};

/**
 * DELETE /api/wrong-questions/:id — 删除错题（仅家长）
 *
 * 验证该错题的儿童属于当前家长，硬删除
 *
 * 响应: { success: true, data: { message } }
 */
export const deleteWrongQuestion = async (req, res, next) => {
  try {
    const wrongQuestionId = parseInt(req.params.id, 10);
    if (Number.isNaN(wrongQuestionId)) {
      throw new ValidationError('错题 ID 必须为数字', 'INVALID_WRONG_QUESTION_ID');
    }

    const parentId = req.user.id;

    // 验证错题存在且其儿童属于当前家长
    const ownerCheck = await pool.query(
      `SELECT wq.id
       FROM wrong_questions wq
       INNER JOIN parent_children pc ON pc.child_id = wq.child_id
       WHERE wq.id = $1 AND pc.parent_id = $2`,
      [wrongQuestionId, parentId]
    );

    if (ownerCheck.rows.length === 0) {
      throw new NotFoundError('错题不存在或无权操作', 'WRONG_QUESTION_NOT_FOUND');
    }

    await pool.query('DELETE FROM wrong_questions WHERE id = $1', [wrongQuestionId]);

    return res.json({
      success: true,
      data: { message: '错题已删除' },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/wrong-questions/:id/review — 订正错题（重新作答，仅儿童）
 *
 * 逻辑：
 *   1. 查错题和原题，验证归属
 *   2. 判分（复用 checkAnswer 逻辑）
 *   3. 正确：review_count+1，更新 next_review_date（艾宾浩斯间隔）
 *            如果 review_count 达到 6 则 is_mastered=true，奖励 5 积分
 *   4. 错误：review_count 不变，重置 next_review_date 为明天（回到第一步）
 *
 * 响应: { success: true, data: { is_correct, correct_answer, explanation, next_review_date, is_mastered, points_earned } }
 */
export const reviewWrongQuestion = async (req, res, next) => {
  const client = await pool.connect();

  try {
    const wrongQuestionId = parseInt(req.params.id, 10);
    if (Number.isNaN(wrongQuestionId)) {
      throw new ValidationError('错题 ID 必须为数字', 'INVALID_WRONG_QUESTION_ID');
    }

    const childId = req.user.id;
    const { answer: submittedAnswer } = req.body;

    await client.query('BEGIN');

    // 1. 查错题和原题（行锁）
    const wqResult = await client.query(
      `SELECT wq.*, q.content AS question_content, q.answer AS question_answer,
              q.explanation AS question_explanation, q.type AS question_type
       FROM wrong_questions wq
       INNER JOIN questions q ON q.id = wq.question_id
       WHERE wq.id = $1 FOR UPDATE`,
      [wrongQuestionId]
    );

    if (wqResult.rows.length === 0) {
      throw new NotFoundError('错题不存在', 'WRONG_QUESTION_NOT_FOUND');
    }

    const wrongQuestion = wqResult.rows[0];

    // 验证错题归属
    if (wrongQuestion.child_id !== childId) {
      throw new ForbiddenError('无权操作他人的错题', 'WRONG_QUESTION_NOT_YOURS');
    }

    // 已掌握的错题不再订正
    if (wrongQuestion.is_mastered) {
      throw new ValidationError('该错题已掌握，无需再订正', 'ALREADY_MASTERED');
    }

    const correctAnswer = wrongQuestion.question_answer;
    const explanation = wrongQuestion.question_explanation;
    const questionType = wrongQuestion.question_type;

    // 2. 判分（传选项列表，兼容答案存 label/下标/文本三种格式）
    const options = (wrongQuestion.question_content && (wrongQuestion.question_content.options || wrongQuestion.question_content.choices)) || [];
    const isCorrect = checkAnswer(submittedAnswer, correctAnswer, questionType, options);

    let nextReviewDate;
    let isNowMastered = false;
    // 错题订正不发放积分（仅推进复习进度）
    let pointsEarned = 0;

    if (isCorrect) {
      // 3. 回答正确：推进复习进度
      const newReviewCount = wrongQuestion.review_count + 1;

      // 判断是否达到掌握等级
      isNowMastered = isMastered(newReviewCount);

      // 计算下次复习日期（已掌握时返回 null）
      nextReviewDate = calculateNextReview(newReviewCount);

      if (isNowMastered) {
        // 完成全部复习轮次，标记掌握并发放积分
        await client.query(
          `UPDATE wrong_questions
           SET review_count = $1, next_review_date = NULL, is_mastered = true,
               mastery_level = $2, updated_at = NOW()
           WHERE id = $3`,
          [newReviewCount, getMaxMasteryLevel(), wrongQuestionId]
        );
      } else {
        // 更新复习次数和下次复习日期
        await client.query(
          `UPDATE wrong_questions
           SET review_count = $1, next_review_date = $2, mastery_level = $3, updated_at = NOW()
           WHERE id = $4`,
          [newReviewCount, nextReviewDate, newReviewCount, wrongQuestionId]
        );
      }
    } else {
      // 4. 回答错误：重置到第一步，明天重新复习
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      nextReviewDate = fmtLocal(tomorrow);

      await client.query(
        `UPDATE wrong_questions
         SET next_review_date = $1, updated_at = NOW()
         WHERE id = $2`,
        [nextReviewDate, wrongQuestionId]
      );
    }

    // 攻克错题达到阈值时解锁「错题攻克」类徽章（与订正结果同一事务）
    let badges = { new_badges: [], points_earned: 0, total: null };
    if (isCorrect && isNowMastered) {
      badges = await unlockBadges(client, childId, [{ type: 'wrong_questions_mastered' }]);
      pointsEarned += badges.points_earned;
    }

    await client.query('COMMIT');

    return res.json({
      success: true,
      data: {
        is_correct: isCorrect,
        correct_answer: correctAnswer,
        explanation: explanation,
        next_review_date: nextReviewDate,
        is_mastered: isNowMastered,
        points_earned: pointsEarned,
        badge_points_earned: badges.points_earned,
        new_badges: badges.new_badges,
      },
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
};

/**
 * GET /api/wrong-questions/export — 导出错题 CSV
 *
 * 返回 Content-Type: text/csv，Content-Disposition: attachment
 * CSV 列: 科目, 题目, 错误日期, 复习次数, 是否掌握, 下次复习日期
 *
 * 权限：
 *   - 儿童: 导出自己的错题
 *   - 家长: 导出所有绑定儿童的错题
 */
export const exportWrongQuestions = async (req, res, next) => {
  try {
    const { role, id: userId } = req.user;

    // 根据角色构建查询条件
    let childFilter;
    let params;

    if (role === 'child') {
      childFilter = 'wq.child_id = $1';
      params = [userId];
    } else {
      childFilter = `wq.child_id IN (SELECT child_id FROM parent_children WHERE parent_id = $1)`;
      params = [userId];
    }

    const sql = `
      SELECT
        COALESCE(s.name, '未分类')  AS subject_name,
        q.content                    AS question_content,
        wq.error_date,
        wq.review_count,
        wq.is_mastered,
        wq.next_review_date,
        u.nickname                   AS child_nickname
      FROM wrong_questions wq
      INNER JOIN questions q ON q.id = wq.question_id
      LEFT JOIN subjects s ON s.id = q.subject_id
      LEFT JOIN users u ON u.id = wq.child_id
      WHERE ${childFilter}
      ORDER BY wq.error_date DESC
    `;

    const result = await pool.query(sql, params);

    // CSV 工具函数：将字段值转为 CSV 安全格式
    // 包含逗号、引号或换行符的字段用双引号包裹，内部双引号转义为两个双引号
    const csvEscape = (value) => {
      if (value === null || value === undefined) {
        return '';
      }
      let str = String(value);

      // JSONB 对象（如题目内容）转为 JSON 字符串
      if (typeof value === 'object') {
        str = JSON.stringify(value);
      }

      if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
        str = `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    // 从题目内容中提取可读的题目文本
    const extractQuestionText = (content) => {
      if (!content) return '';
      if (typeof content === 'string') return content;
      // content 是 JSONB，通常包含 question 字段
      if (content.question) return content.question;
      // 退而求其次：转为 JSON 字符串
      return JSON.stringify(content);
    };

    // 构建 CSV 内容
    const headers = ['科目', '题目', '错误日期', '复习次数', '是否掌握', '下次复习日期'];
    const rows = result.rows.map((row) => [
      csvEscape(row.subject_name),
      csvEscape(extractQuestionText(row.question_content)),
      csvEscape(row.error_date),
      csvEscape(row.review_count),
      csvEscape(row.is_mastered ? '是' : '否'),
      csvEscape(row.next_review_date || ''),
    ]);

    // 添加 BOM 头确保 Excel 正确识别 UTF-8 编码
    const bom = '\uFEFF';
    const csvContent = bom + [headers, ...rows].map((r) => r.join(',')).join('\r\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename=wrong_questions.csv');

    return res.send(csvContent);
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/wrong-questions/due — 获取当前儿童到期需要复习的错题
 *
 * 便捷接口，直接调用 ebbinghaus 服务的 getDueReviews
 * 仅儿童可调用（查看自己的复习任务）
 *
 * 响应: { success: true, data: { due_reviews: [...], count: N } }
 */
export const getDueReviewsController = async (req, res, next) => {
  try {
    const { role, id: userId } = req.user;

    // 家长可以查看所有绑定儿童的到期错题
    let dueReviews;

    if (role === 'child') {
      dueReviews = await getDueReviews(userId);
    } else {
      // 家长：查询所有绑定儿童的到期错题
      const result = await pool.query(
        `SELECT
           wq.*,
           q.content       AS question_content,
           q.answer        AS question_answer,
           q.explanation   AS question_explanation,
           q.type          AS question_type,
           q.subject_id    AS subject_id,
           s.name          AS subject_name,
           s.icon          AS subject_icon,
           u.nickname      AS child_nickname
         FROM wrong_questions wq
         INNER JOIN questions q ON q.id = wq.question_id
         LEFT JOIN subjects s ON s.id = q.subject_id
         LEFT JOIN users u ON u.id = wq.child_id
         WHERE wq.child_id IN (
           SELECT child_id FROM parent_children WHERE parent_id = $1
         )
         AND wq.is_mastered = false
         AND wq.next_review_date <= CURRENT_DATE
         ORDER BY wq.next_review_date ASC`,
        [userId]
      );
      dueReviews = result.rows;
    }

    return res.json({
      success: true,
      data: {
        due_reviews: dueReviews,
        count: dueReviews.length,
      },
    });
  } catch (err) {
    next(err);
  }
};

export default {
  getWrongQuestions,
  getWrongQuestionStats,
  createWrongQuestion,
  markMastered,
  deleteWrongQuestion,
  reviewWrongQuestion,
  exportWrongQuestions,
  getDueReviewsController,
};

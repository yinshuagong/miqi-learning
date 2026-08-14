// 题库路由
// 「米奇学习大闯关」题库与答题模块路由定义
//
// 端点概览：
//   GET  /api/questions           获取题目列表（按学科/年级/难度筛选，支持随机出题）
//   POST /api/questions/:id/submit 提交答案（仅儿童，自动判分 + 积分发放 + 错题收集）

import { Router } from 'express';
import { body, param, query } from 'express-validator';
import { authenticate } from '../middleware/auth.js';
import { requireChild, requireParent } from '../middleware/role.js';
import { validateRequest } from '../middleware/validator.js';
import questionController from '../controllers/questionController.js';

const router = Router();

// ============ 参数校验规则 ============

/**
 * 获取题目列表的 query 校验链
 * - subject_id: 可选，正整数
 * - grade_level: 可选，1-6 的整数
 * - difficulty: 可选，basic 或 challenge
 * - limit: 可选，1-50 的整数，默认 10
 * - random: 可选，布尔值字符串 'true' / 'false'，默认 true
 */
const getQuestionsValidation = [
  query('subject_id')
    .optional()
    .isInt({ min: 1 })
    .withMessage('subject_id 必须为正整数'),
  query('grade_level')
    .optional()
    .isInt({ min: 1, max: 6 })
    .withMessage('grade_level 必须为 1-6 的整数'),
  query('difficulty')
    .optional()
    .isIn(['basic', 'challenge'])
    .withMessage('difficulty 必须为 basic 或 challenge'),
  query('limit')
    .optional()
    .isInt({ min: 1, max: 200 })
    .withMessage('limit 必须为 1-200 的整数'),
  query('random')
    .optional()
    .isIn(['true', 'false'])
    .withMessage('random 必须为 true 或 false'),
];

/**
 * 提交答案的参数校验链
 * - id: 路径参数，正整数
 * - answer: 必填，不能为 null/undefined（允许 false / 0 / 空字符串以外的假值）
 *   注：answer 的具体结构由题型决定，此处仅校验字段存在性
 */
const submitAnswerValidation = [
  param('id').isInt({ min: 1 }).withMessage('题目 ID 必须为正整数'),
  body('answer')
    .exists({ checkNull: true })
    .withMessage('答案不能为空'),
];

// ============ 路由定义 ============

// 获取单元列表（按科目/年级筛选，人教版教材单元）
router.get('/topics', authenticate, questionController.listTopics);

// 获取题目列表（家长和儿童均可访问，需登录）
router.get(
  '/',
  authenticate,
  getQuestionsValidation,
  validateRequest,
  questionController.getQuestions
);

// 提交答案（仅儿童）
router.post(
  '/:id/submit',
  authenticate,
  requireChild(),
  submitAnswerValidation,
  validateRequest,
  questionController.submitAnswer
);

// ============ 家长管理题目 ============

/**
 * 添加题目（仅家长）
 * body: { subject_id, grade_level, difficulty, type, content, answer, explanation?, points? }
 */
const createQuestionValidation = [
  body('subject_id').isInt({ min: 1 }).withMessage('科目 ID 必须为正整数'),
  body('grade_level').isInt({ min: 1, max: 6 }).withMessage('年级必须为 1-6'),
  body('difficulty').isIn(['basic', 'challenge']).withMessage('难度必须为 basic 或 challenge'),
  body('type').isIn(['single_choice', 'true_false', 'fill_blank']).withMessage('题型仅支持单选/判断/填空'),
  body('content').isObject().withMessage('题目内容格式错误'),
  body('content.question').trim().isLength({ min: 1, max: 500 }).withMessage('题干必填，最多 500 字'),
  body('answer').exists({ checkNull: true }).withMessage('答案不能为空'),
  body('explanation').optional().isLength({ max: 1000 }).withMessage('解析最多 1000 字'),
];

// 家长添加题目
router.post(
  '/',
  authenticate,
  requireParent(),
  createQuestionValidation,
  validateRequest,
  questionController.createQuestion
);

// 家长批量导入题目（仅家长）
// body: { questions: [...] }
router.post(
  '/import',
  authenticate,
  requireParent(),
  body('questions').isArray({ min: 1, max: 500 }).withMessage('questions 必须为 1-500 条'),
  validateRequest,
  questionController.importQuestions
);

// 家长删除题目（软删）
router.delete(
  '/:id',
  authenticate,
  requireParent(),
  param('id').isInt({ min: 1 }).withMessage('题目 ID 必须为正整数'),
  validateRequest,
  questionController.deleteQuestion
);

export default router;

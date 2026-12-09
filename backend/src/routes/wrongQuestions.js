// 错题路由
// 「米奇学习大闯关」错题模块路由定义
// 挂载路径：/api/wrong-questions
//
// 端点概览：
//   GET    /api/wrong-questions           获取错题列表（支持按科目/掌握状态/到期筛选）
//   GET    /api/wrong-questions/due       获取到期需要复习的错题
//   GET    /api/wrong-questions/export    导出错题 CSV
//   POST   /api/wrong-questions           家长手动新增错题
//   PUT    /api/wrong-questions/:id/mastered  标记错题已掌握（仅儿童）
//   POST   /api/wrong-questions/:id/review    订正错题（仅儿童）
//   DELETE /api/wrong-questions/:id       删除错题（仅家长）

import { Router } from 'express';
import { body, param, query } from 'express-validator';
import { authenticate } from '../middleware/auth.js';
import { requireParent, requireChild } from '../middleware/role.js';
import { validateRequest } from '../middleware/validator.js';
import wrongQuestionController from '../controllers/wrongQuestionController.js';

const router = Router();

// ============ 参数校验规则 ============

/**
 * 新增错题的参数校验链
 * 支持两种模式：
 *   1. { child_id, question_id }              — 引用已有题目
 *   2. { child_id, subject_id, content, answer } — 新建题目并加入错题本
 */
const createWrongQuestionValidation = [
  body('child_id')
    .isInt({ min: 1 })
    .withMessage('儿童 ID 必须为正整数'),
  body('question_id')
    .optional()
    .isInt({ min: 1 })
    .withMessage('题目 ID 必须为正整数'),
  // 模式二的字段（question_id 为空时必填）
  body('subject_id')
    .optional()
    .isInt({ min: 1 })
    .withMessage('科目 ID 必须为正整数'),
  body('content')
    .optional()
    .custom((value) => {
      // content 可以是对象或 JSON 字符串
      if (value === undefined || value === null) return true;
      if (typeof value === 'object') return true;
      if (typeof value === 'string') {
        try {
          JSON.parse(value);
          return true;
        } catch {
          return false;
        }
      }
      return false;
    })
    .withMessage('题目内容必须是 JSON 对象或合法的 JSON 字符串'),
  body('answer')
    .optional()
    .custom((value) => {
      if (value === undefined || value === null) return true;
      if (typeof value === 'object') return true;
      if (typeof value === 'string') {
        try {
          JSON.parse(value);
          return true;
        } catch {
          return false;
        }
      }
      return false;
    })
    .withMessage('答案必须是 JSON 对象或合法的 JSON 字符串'),
  body('explanation')
    .optional()
    .isString()
    .withMessage('解析必须是字符串'),
];

/**
 * 订正错题的参数校验链
 */
const reviewWrongQuestionValidation = [
  param('id').isInt({ min: 1 }).withMessage('错题 ID 必须为正整数'),
  body('answer')
    .notEmpty()
    .withMessage('提交的答案不能为空'),
];

/**
 * 列表查询的参数校验链
 */
const listQueryValidation = [
  query('subject_id')
    .optional()
    .isInt({ min: 1 })
    .withMessage('科目 ID 必须为正整数'),
  query('is_mastered')
    .optional()
    .isIn(['true', 'false', true, false])
    .withMessage('is_mastered 必须为 true 或 false'),
  query('due_only')
    .optional()
    .isIn(['true', 'false', true, false])
    .withMessage('due_only 必须为 true 或 false'),
];

// ============ 路由定义 ============

// 获取错题列表（家长和儿童均可访问）
router.get(
  '/',
  authenticate,
  listQueryValidation,
  validateRequest,
  wrongQuestionController.getWrongQuestions
);

// 获取错题统计（必须在 /:id 相关路由之前）
const statsQueryValidation = [
  query('child_id')
    .optional()
    .isInt({ min: 1 })
    .withMessage('儿童 ID 必须为正整数'),
];

router.get(
  '/stats',
  authenticate,
  statsQueryValidation,
  validateRequest,
  wrongQuestionController.getWrongQuestionStats
);

// 获取到期需要复习的错题
router.get(
  '/due',
  authenticate,
  wrongQuestionController.getDueReviewsController
);

// 导出错题 CSV
// 注意：此路由必须放在 /:id 之前，否则 export 会被当作 :id 参数
router.get(
  '/export',
  authenticate,
  wrongQuestionController.exportWrongQuestions
);

// 家长手动新增错题
router.post(
  '/',
  authenticate,
  requireParent(),
  createWrongQuestionValidation,
  validateRequest,
  wrongQuestionController.createWrongQuestion
);

// 标记错题已掌握（仅儿童）
router.put(
  '/:id/mastered',
  authenticate,
  requireChild(),
  param('id').isInt({ min: 1 }).withMessage('错题 ID 必须为正整数'),
  validateRequest,
  wrongQuestionController.markMastered
);

// 订正错题（仅儿童）
router.post(
  '/:id/review',
  authenticate,
  requireChild(),
  reviewWrongQuestionValidation,
  validateRequest,
  wrongQuestionController.reviewWrongQuestion
);

// 删除错题（仅家长）
router.delete(
  '/:id',
  authenticate,
  requireParent(),
  param('id').isInt({ min: 1 }).withMessage('错题 ID 必须为正整数'),
  validateRequest,
  wrongQuestionController.deleteWrongQuestion
);

export default router;

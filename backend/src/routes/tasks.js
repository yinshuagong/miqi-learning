// 任务路由
// 「米奇学习大闯关」任务模块路由定义
//
// 端点概览：
//   GET    /api/tasks            获取任务列表（家长看全部，儿童看活跃任务 + 完成状态）
//   POST   /api/tasks            创建任务（仅家长）
//   PUT    /api/tasks/:id        修改任务（仅家长，且为本人创建）
//   DELETE /api/tasks/:id        删除任务（仅家长，且为本人创建）
//   POST   /api/tasks/:id/complete  完成任务（仅儿童，防重复领取积分）

import { Router } from 'express';
import { body, param } from 'express-validator';
import { authenticate } from '../middleware/auth.js';
import { requireParent, requireChild } from '../middleware/role.js';
import { validateRequest } from '../middleware/validator.js';
import taskController from '../controllers/taskController.js';

const router = Router();

// ============ 参数校验规则 ============

/**
 * 创建任务的参数校验链
 * - title: 必填，1-200 字符
 * - description: 可选，字符串
 * - points: 可选，1-100 之间的整数，默认 5
 * - repeat_type: 可选，daily 或 once，默认 daily
 * - category: 可选，字符串
 */
const createTaskValidation = [
  body('title')
    .trim()
    .notEmpty()
    .withMessage('任务标题不能为空')
    .isLength({ max: 200 })
    .withMessage('任务标题不能超过 200 个字符'),
  body('description')
    .optional()
    .isString()
    .withMessage('任务描述必须是字符串'),
  body('points')
    .optional()
    .isInt({ min: 1, max: 100 })
    .withMessage('积分必须在 1-100 之间'),
  body('repeat_type')
    .optional()
    .isIn(['daily', 'once'])
    .withMessage('重复类型必须是 daily 或 once'),
  body('category')
    .optional()
    .isString()
    .withMessage('任务分类必须是字符串'),
  body('daily_limit')
    .optional()
    .isInt({ min: 1, max: 20 })
    .withMessage('每日完成次数必须在 1-20 之间'),
];

/**
 * 修改任务的参数校验链
 * 至少需要提供一个可更新字段
 */
const updateTaskValidation = [
  param('id').isInt({ min: 1 }).withMessage('任务 ID 必须为正整数'),
  body('title')
    .optional()
    .trim()
    .isLength({ min: 1, max: 200 })
    .withMessage('任务标题不能为空且不能超过 200 个字符'),
  body('description')
    .optional()
    .isString()
    .withMessage('任务描述必须是字符串'),
  body('points')
    .optional()
    .isInt({ min: 1, max: 100 })
    .withMessage('积分必须在 1-100 之间'),
  body('repeat_type')
    .optional()
    .isIn(['daily', 'once'])
    .withMessage('重复类型必须是 daily 或 once'),
  body('category')
    .optional()
    .isString()
    .withMessage('任务分类必须是字符串'),
  body('is_active')
    .optional()
    .isBoolean()
    .withMessage('is_active 必须是布尔值'),
  body('daily_limit')
    .optional()
    .isInt({ min: 1, max: 20 })
    .withMessage('每日完成次数必须在 1-20 之间'),
];

/**
 * 完成任务的参数校验链
 */
const completeTaskValidation = [
  param('id').isInt({ min: 1 }).withMessage('任务 ID 必须为正整数'),
];

const reorderTasksValidation = [
  body('ids')
    .isArray({ min: 1, max: 500 })
    .withMessage('任务顺序必须包含 1-500 个任务'),
  body('ids.*')
    .isInt({ min: 1 })
    .withMessage('任务 ID 必须为正整数'),
];

// ============ 路由定义 ============

// 获取任务列表（家长和儿童均可访问）
router.get('/', authenticate, taskController.getTasks);

// 创建任务（仅家长）
router.post(
  '/',
  authenticate,
  requireParent(),
  createTaskValidation,
  validateRequest,
  taskController.createTask
);

// 儿童保存个人任务顺序（必须位于 /:id 之前）
router.put(
  '/reorder',
  authenticate,
  requireChild(),
  reorderTasksValidation,
  validateRequest,
  taskController.reorderTasks
);

// 修改任务（仅家长）
router.put(
  '/:id',
  authenticate,
  requireParent(),
  updateTaskValidation,
  validateRequest,
  taskController.updateTask
);

// 删除任务（仅家长）
router.delete(
  '/:id',
  authenticate,
  requireParent(),
  param('id').isInt({ min: 1 }).withMessage('任务 ID 必须为正整数'),
  validateRequest,
  taskController.deleteTask
);

// 完成任务（仅儿童）
router.post(
  '/:id/complete',
  authenticate,
  requireChild(),
  completeTaskValidation,
  validateRequest,
  taskController.completeTask
);

export default router;

// 习惯路由
// 「米奇学习大闯关」习惯模块路由定义
//
// 端点概览：
//   GET    /api/habits              获取习惯列表（家长看绑定儿童概况，儿童看自己打卡状态）
//   GET    /api/habits/statistics   打卡统计（每日/每周统计 + 每个习惯连续天数）
//   POST   /api/habits/:id/checkin  习惯打卡（仅儿童，防重复 + 徽章解锁）

import { Router } from 'express';
import { body, param, query } from 'express-validator';
import { authenticate } from '../middleware/auth.js';
import { requireChild, requireParent } from '../middleware/role.js';
import { validateRequest } from '../middleware/validator.js';
import habitController from '../controllers/habitController.js';

const router = Router();

// ============ 参数校验规则 ============

/**
 * 习惯列表参数校验链
 * - category: 可选，study / life / sport
 */
const listValidation = [
  query('category')
    .optional()
    .isIn(['study', 'life', 'sport'])
    .withMessage('category 必须是 study、life 或 sport'),
];

/**
 * 打卡参数校验链
 * - id: 路径参数，正整数
 */
const checkinValidation = [
  param('id').isInt({ min: 1 }).withMessage('习惯 ID 必须为正整数'),
];

const reorderHabitsValidation = [
  body('ids')
    .isArray({ min: 1, max: 500 })
    .withMessage('习惯顺序必须包含 1-500 个习惯'),
  body('ids.*')
    .isInt({ min: 1 })
    .withMessage('习惯 ID 必须为正整数'),
];

/**
 * 统计参数校验链
 * - child_id: 可选，正整数（家长指定查看的儿童）
 * - period: 可选，week 或 month，默认 week
 */
const statisticsValidation = [
  query('child_id')
    .optional()
    .isInt({ min: 1 })
    .withMessage('child_id 必须为正整数'),
  query('period')
    .optional()
    .isIn(['week', 'month', 'all'])
    .withMessage('period 必须是 week、month 或 all'),
];

// ============ 路由定义 ============

// 获取习惯列表（家长和儿童均可访问）
router.get(
  '/',
  authenticate,
  listValidation,
  validateRequest,
  habitController.getHabits
);

// 打卡统计（家长和儿童均可访问）
// 注意：静态路由 /statistics 需在动态路由 /:id 之前注册，避免被当作路径参数
router.get(
  '/statistics',
  authenticate,
  statisticsValidation,
  validateRequest,
  habitController.getStatistics
);

// 儿童保存个人习惯顺序（必须位于 /:id 之前）
router.put(
  '/reorder',
  authenticate,
  requireChild(),
  reorderHabitsValidation,
  validateRequest,
  habitController.reorderHabits
);

// 习惯打卡（仅儿童）
router.post(
  '/:id/checkin',
  authenticate,
  requireChild(),
  checkinValidation,
  validateRequest,
  habitController.checkinHabit
);

// ============ 家长管理习惯 ============

/**
 * 创建习惯（仅家长）
 * body: { name, category, icon?, description?, sort_order? }
 */
const createHabitValidation = [
  body('name').trim().isLength({ min: 1, max: 100 }).withMessage('习惯名称必填，最多 100 字'),
  body('category').isIn(['study', 'life', 'sport']).withMessage('分类必须是 study、life 或 sport'),
  body('icon').optional({ nullable: true }).isLength({ max: 50 }).withMessage('图标最多 50 字符'),
  body('description').optional({ nullable: true }).isLength({ max: 500 }).withMessage('描述最多 500 字'),
];

const updateHabitValidation = [
  param('id').isInt({ min: 1 }).withMessage('习惯 ID 必须为正整数'),
  body('name').optional().trim().isLength({ min: 1, max: 100 }).withMessage('习惯名称最多 100 字'),
  body('category').optional().isIn(['study', 'life', 'sport']).withMessage('分类必须是 study、life 或 sport'),
];

// 家长创建习惯
router.post(
  '/',
  authenticate,
  requireParent(),
  createHabitValidation,
  validateRequest,
  habitController.createHabit
);

// 家长编辑习惯
router.put(
  '/:id',
  authenticate,
  requireParent(),
  updateHabitValidation,
  validateRequest,
  habitController.updateHabit
);

// 家长删除习惯（软删）
router.delete(
  '/:id',
  authenticate,
  requireParent(),
  param('id').isInt({ min: 1 }).withMessage('习惯 ID 必须为正整数'),
  validateRequest,
  habitController.deleteHabit
);

export default router;

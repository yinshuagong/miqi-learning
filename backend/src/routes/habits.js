// 习惯路由
// 「米奇学习大闯关」习惯模块路由定义
//
// 端点概览：
//   GET    /api/habits              获取习惯列表（家长看绑定儿童概况，儿童看自己打卡状态）
//   GET    /api/habits/statistics   打卡统计（每日/每周统计 + 每个习惯连续天数）
//   POST   /api/habits/:id/checkin  习惯打卡（仅儿童，防重复 + 徽章解锁）

import { Router } from 'express';
import { param, query } from 'express-validator';
import { authenticate } from '../middleware/auth.js';
import { requireChild } from '../middleware/role.js';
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
    .isIn(['week', 'month'])
    .withMessage('period 必须是 week 或 month'),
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

// 习惯打卡（仅儿童）
router.post(
  '/:id/checkin',
  authenticate,
  requireChild(),
  checkinValidation,
  validateRequest,
  habitController.checkinHabit
);

export default router;

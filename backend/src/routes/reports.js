// 学习报告路由
// 「米奇学习大闯关」报告模块路由定义
//
// 端点概览：
//   GET /api/reports/daily     每日学习报告（儿童看自己；家长可指定 child_id 或查看所有儿童汇总）
//   GET /api/reports/weekly    每周学习报告（含错题统计、薄弱知识点、习惯连续天数、宠物成长）
//   GET /api/reports/range     近 N 天逐日报告
//   GET /api/reports/settings  儿童学习设置（每日学习时长上限 / 每日答题目标）
//   PUT /api/reports/settings  保存儿童学习设置（仅家长）

import { Router } from 'express';
import { body, query } from 'express-validator';
import { authenticate } from '../middleware/auth.js';
import { requireParent } from '../middleware/role.js';
import { validateRequest } from '../middleware/validator.js';
import reportController from '../controllers/reportController.js';

const router = Router();

// ============ 参数校验规则 ============

/**
 * 每日报告参数校验链
 * - date: 可选，YYYY-MM-DD 格式日期
 * - child_id: 可选，正整数（仅家长使用）
 */
const dailyReportValidation = [
  query('date')
    .optional()
    .isISO8601()
    .withMessage('日期格式无效，请使用 YYYY-MM-DD'),
  query('child_id')
    .optional()
    .isInt({ min: 1 })
    .withMessage('child_id 必须为正整数'),
];

/**
 * 每周报告参数校验链
 * - child_id: 可选，正整数（家长必填，儿童忽略）
 */
const weeklyReportValidation = [
  query('child_id')
    .optional()
    .isInt({ min: 1 })
    .withMessage('child_id 必须为正整数'),
];

/**
 * 区间报告参数校验链（近 N 天，小程序家长总览用）
 * - child_id: 可选，正整数（家长必填，儿童忽略）
 * - days: 可选，1-60（默认 7）
 */
const rangeReportValidation = [
  query('child_id')
    .optional()
    .isInt({ min: 1 })
    .withMessage('child_id 必须为正整数'),
  query('days')
    .optional()
    .isInt({ min: 1, max: 60 })
    .withMessage('days 必须为 1-60 之间的整数'),
];

// ============ 路由定义 ============

// 每日学习报告（家长和儿童均可访问）
router.get('/daily', authenticate, dailyReportValidation, validateRequest, reportController.getDailyReport);

// 每周学习报告（家长和儿童均可访问）
router.get('/weekly', authenticate, weeklyReportValidation, validateRequest, reportController.getWeeklyReport);

// 区间学习报告（近 N 天逐日数据，家长和儿童均可访问）
router.get('/range', authenticate, rangeReportValidation, validateRequest, reportController.getRangeReport);

// ============ 学习设置 ============
// GET  家长需带 child_id（校验绑定关系），儿童读自己的
// PUT  仅家长；字段可选，传 null 表示清空

const settingsQueryValidation = [
  query('child_id')
    .optional()
    .isInt({ min: 1 })
    .withMessage('child_id 必须为正整数'),
];

const settingsBodyValidation = [
  body('child_id')
    .isInt({ min: 1 })
    .withMessage('child_id 必须为正整数'),
  body('study_time_limit')
    .optional({ values: 'null' })
    .isInt({ min: 1, max: 600 })
    .withMessage('study_time_limit 必须是 1-600 的整数，或传 null 清空'),
  body('daily_goal')
    .optional({ values: 'null' })
    .isInt({ min: 1, max: 500 })
    .withMessage('daily_goal 必须是 1-500 的整数，或传 null 清空'),
];

router.get('/settings', authenticate, settingsQueryValidation, validateRequest, reportController.getSettings);

router.put(
  '/settings',
  authenticate,
  requireParent(),
  settingsBodyValidation,
  validateRequest,
  reportController.updateSettings
);

export default router;

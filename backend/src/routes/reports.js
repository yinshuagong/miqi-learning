// 学习报告路由
// 「米奇学习大闯关」报告模块路由定义
//
// 端点概览：
//   GET /api/reports/daily   每日学习报告（儿童看自己；家长可指定 child_id 或查看所有儿童汇总）
//   GET /api/reports/weekly  每周学习报告（含错题统计、薄弱知识点、习惯连续天数、宠物成长）

import { Router } from 'express';
import { query } from 'express-validator';
import { authenticate } from '../middleware/auth.js';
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

// ============ 路由定义 ============

// 每日学习报告（家长和儿童均可访问）
router.get('/daily', authenticate, dailyReportValidation, validateRequest, reportController.getDailyReport);

// 每周学习报告（家长和儿童均可访问）
router.get('/weekly', authenticate, weeklyReportValidation, validateRequest, reportController.getWeeklyReport);

export default router;

// 积分明细路由
import { Router } from 'express';
import { query, param } from 'express-validator';
import { authenticate } from '../middleware/auth.js';
import { requireParent } from '../middleware/role.js';
import { validateRequest } from '../middleware/validator.js';
import pointController from '../controllers/pointController.js';
import pointDeductController from '../controllers/pointDeductController.js';

const router = Router();

router.get(
  '/ledger',
  authenticate,
  [
    query('child_id').optional().isInt({ min: 1 }).withMessage('child_id 必须为正整数'),
    query('limit').optional().isInt({ min: 1, max: 200 }).withMessage('limit 必须在 1-200 之间'),
  ],
  validateRequest,
  pointController.getLedger
);

// 家长直接扣除孩子积分（无需审批）
router.post(
  '/deduct',
  authenticate,
  requireParent(),
  pointDeductController.deductPointsByParent
);

// 撤销扣除（退回积分）
router.post(
  '/deduct/:id/revert',
  authenticate,
  requireParent(),
  [param('id').isInt({ min: 1 }).withMessage('记录 ID 必须为正整数')],
  validateRequest,
  pointDeductController.revertDeduction
);

// 扣除记录（家长=名下孩子，儿童=自己）
router.get(
  '/deduct-records',
  authenticate,
  pointDeductController.listDeductions
);

export default router;

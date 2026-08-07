// 积分明细路由
import { Router } from 'express';
import { query } from 'express-validator';
import { authenticate } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validator.js';
import pointController from '../controllers/pointController.js';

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

export default router;

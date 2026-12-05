// 审核路由（家长审核孩子的任务完成/习惯打卡）
import { Router } from 'express';
import { param, query } from 'express-validator';
import { authenticate } from '../middleware/auth.js';
import { requireChild, requireParent } from '../middleware/role.js';
import { validateRequest } from '../middleware/validator.js';
import reviewController from '../controllers/reviewController.js';

const router = Router();

// 家长查看审核记录（默认待审核）
router.get(
  '/',
  authenticate,
  requireParent(),
  [
    query('type').optional().isIn(['all', 'task', 'habit']).withMessage('type 必须是 all/task/habit'),
    query('status').optional().isIn(['all', 'pending', 'approved', 'rejected', 'cancelled']).withMessage('status 必须是 all/pending/approved/rejected/cancelled'),
  ],
  validateRequest,
  reviewController.listReviews
);

// 儿童撤销自己的待审核记录
router.post(
  '/:kind/:id/cancel',
  authenticate,
  requireChild(),
  [param('kind').isIn(['task', 'habit']).withMessage('kind 必须是 task/habit'), param('id').isInt({ min: 1 })],
  validateRequest,
  reviewController.cancelSubmission
);

// 审核通过（任务或习惯）
router.post(
  '/:kind/:id/approve',
  authenticate,
  requireParent(),
  [param('kind').isIn(['task', 'habit']).withMessage('kind 必须是 task/habit'), param('id').isInt({ min: 1 })],
  validateRequest,
  reviewController.approveReview
);

// 拒绝（任务或习惯）
router.post(
  '/:kind/:id/reject',
  authenticate,
  requireParent(),
  [param('kind').isIn(['task', 'habit']).withMessage('kind 必须是 task/habit'), param('id').isInt({ min: 1 })],
  validateRequest,
  reviewController.rejectReview
);

// 撤销审核（任务或习惯，仅已通过）
router.post(
  '/:kind/:id/revert',
  authenticate,
  requireParent(),
  [param('kind').isIn(['task', 'habit']).withMessage('kind 必须是 task/habit'), param('id').isInt({ min: 1 })],
  validateRequest,
  reviewController.revertReview
);

export default router;

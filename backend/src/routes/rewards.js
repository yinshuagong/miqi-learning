// 奖励路由 rewards.js
// 「米奇学习大闯关」家长自定义积分兑换奖励
//
// 端点概览：
//   GET    /api/rewards            获取奖励列表（家长=自己的，儿童=家长的）
//   POST   /api/rewards            家长创建奖励
//   PUT    /api/rewards/:id        家长编辑奖励
//   DELETE /api/rewards/:id        家长删除奖励（软删）
//   POST   /api/rewards/:id/redeem 儿童兑换奖励（扣积分）
//   GET    /api/rewards/redemptions        兑换记录（家长=全部孩子，儿童=自己）
//   PUT    /api/rewards/redemptions/:id    家长标记兑现/取消

import { Router } from 'express';
import { body, param } from 'express-validator';
import { authenticate } from '../middleware/auth.js';
import { requireParent, requireChild } from '../middleware/role.js';
import { validateRequest } from '../middleware/validator.js';
import rewardController from '../controllers/rewardController.js';

const router = Router();

// ============ 参数校验规则 ============

const rewardValidation = [
  body('title')
    .trim()
    .isLength({ min: 1, max: 100 })
    .withMessage('奖励标题必填，最多 100 字'),
  body('points')
    .isInt({ min: 1, max: 10000 })
    .withMessage('积分必须为 1-10000 的整数'),
  body('description')
    .optional({ nullable: true })
    .isLength({ max: 500 })
    .withMessage('描述最多 500 字'),
  body('icon')
    .optional({ nullable: true })
    .isLength({ max: 10 })
    .withMessage('图标最多 10 字符'),
];

const updateRewardValidation = [
  param('id').isInt({ min: 1 }).withMessage('奖励 ID 必须为正整数'),
  body('title').optional().trim().isLength({ min: 1, max: 100 }).withMessage('奖励标题最多 100 字'),
  body('points').optional().isInt({ min: 1, max: 10000 }).withMessage('积分必须为 1-10000 的整数'),
  body('is_active').optional().isBoolean().withMessage('is_active 必须为布尔值'),
];

const redeemValidation = [
  param('id').isInt({ min: 1 }).withMessage('奖励 ID 必须为正整数'),
];

const redemptionStatusValidation = [
  param('id').isInt({ min: 1 }).withMessage('记录 ID 必须为正整数'),
  body('status').isIn(['done', 'cancelled']).withMessage('status 必须为 done 或 cancelled'),
];

// ============ 路由定义 ============

// 获取奖励列表（家长和儿童均可）
router.get('/', authenticate, rewardController.getRewards);

// 兑换记录（家长=全部孩子，儿童=自己）
// 注意：必须放在 /:id 路由之前，避免 /redemptions 被当作 :id
router.get('/redemptions', authenticate, rewardController.getRedemptions);

// 家长标记兑换状态
router.put(
  '/redemptions/:id',
  authenticate,
  requireParent(),
  redemptionStatusValidation,
  validateRequest,
  rewardController.completeRedemption
);

// 家长审核兑换申请：通过（扣积分）
router.post(
  '/redemptions/:id/approve',
  authenticate,
  requireParent(),
  rewardController.approveRedemption
);

// 家长审核兑换申请：拒绝（不扣积分）
router.post(
  '/redemptions/:id/reject',
  authenticate,
  requireParent(),
  rewardController.rejectRedemption
);

// 家长创建奖励
router.post(
  '/',
  authenticate,
  requireParent(),
  rewardValidation,
  validateRequest,
  rewardController.createReward
);

// 家长编辑奖励
router.put(
  '/:id',
  authenticate,
  requireParent(),
  updateRewardValidation,
  validateRequest,
  rewardController.updateReward
);

// 家长删除奖励
router.delete(
  '/:id',
  authenticate,
  requireParent(),
  param('id').isInt({ min: 1 }).withMessage('奖励 ID 必须为正整数'),
  validateRequest,
  rewardController.deleteReward
);

// 儿童兑换奖励
router.post(
  '/:id/redeem',
  authenticate,
  requireChild(),
  redeemValidation,
  validateRequest,
  rewardController.redeemReward
);

export default router;

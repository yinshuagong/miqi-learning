// 宠物路由
// 「米奇学习大闯关」宠物模块路由定义
//
// 端点概览：
//   GET    /api/pet                    获取宠物状态（仅儿童）
//   POST   /api/pet/feed               喂食宠物（仅儿童，购买食物并食用）
//   POST   /api/pet/interact           与宠物互动（仅儿童，每日3次）
//   GET    /api/pet/items              获取商城商品列表（家长和儿童均可）
//   POST   /api/pet/items/:id/purchase 购买商品（仅儿童）
//   POST   /api/pet/items/:id/equip    装备装扮（仅儿童）

import { Router } from 'express';
import { body, param } from 'express-validator';
import { authenticate } from '../middleware/auth.js';
import { requireChild } from '../middleware/role.js';
import { validateRequest } from '../middleware/validator.js';
import petController from '../controllers/petController.js';

const router = Router();

// ============ 参数校验规则 ============

/**
 * 喂食参数校验链
 * - item_id: 必填，正整数
 */
const feedValidation = [
  body('item_id')
    .isInt({ min: 1 })
    .withMessage('item_id 必须为正整数'),
];

/**
 * 商品 ID 路径参数校验链
 * - id: 正整数
 */
const itemIdValidation = [
  param('id').isInt({ min: 1 }).withMessage('商品 ID 必须为正整数'),
];

// ============ 路由定义 ============

// 获取宠物状态（仅儿童）
router.get(
  '/',
  authenticate,
  requireChild(),
  petController.getPet
);

// 喂食宠物（仅儿童）
router.post(
  '/feed',
  authenticate,
  requireChild(),
  feedValidation,
  validateRequest,
  petController.feedPet
);

// 与宠物互动（仅儿童）
router.post(
  '/interact',
  authenticate,
  requireChild(),
  petController.interactPet
);

// 获取商城商品列表（家长和儿童均可访问）
router.get(
  '/items',
  authenticate,
  petController.getItems
);

// 购买商品（仅儿童）
router.post(
  '/items/:id/purchase',
  authenticate,
  requireChild(),
  itemIdValidation,
  validateRequest,
  petController.purchaseItem
);

// 装备装扮（仅儿童）
router.post(
  '/items/:id/equip',
  authenticate,
  requireChild(),
  itemIdValidation,
  validateRequest,
  petController.equipItem
);

export default router;

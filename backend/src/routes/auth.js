// 认证路由
// 挂载路径：/api/auth
// 提供注册、登录、登出、获取当前用户、儿童账号管理、模式切换

import { Router } from 'express';
import { body } from 'express-validator';
import { authenticate } from '../middleware/auth.js';
import { requireParent } from '../middleware/role.js';
import { validateRequest } from '../middleware/validator.js';
import authController from '../controllers/authController.js';

const router = Router();

// ============ 家长注册 ============
// POST /api/auth/register
router.post(
  '/register',
  [
    body('username')
      .isLength({ min: 3, max: 50 })
      .withMessage('用户名长度需在 3-50 个字符之间')
      .trim(),
    body('password')
      .isLength({ min: 6 })
      .withMessage('密码至少 6 位'),
    body('nickname')
      .notEmpty()
      .withMessage('昵称不能为空')
      .trim(),
  ],
  validateRequest,
  authController.register
);

// ============ 登录 ============
// POST /api/auth/login
router.post(
  '/login',
  [
    body('username').notEmpty().withMessage('用户名不能为空').trim(),
    body('password').notEmpty().withMessage('密码不能为空'),
  ],
  validateRequest,
  authController.login
);

// ============ 登出 ============
// POST /api/auth/logout
router.post('/logout', authenticate, authController.logout);

// ============ 获取当前用户信息 ============
// GET /api/auth/me
router.get('/me', authenticate, authController.me);

// ============ 儿童账号管理 ============

// POST /api/auth/children — 家长创建儿童账号
router.post(
  '/children',
  authenticate,
  requireParent(),
  [
    body('username')
      .isLength({ min: 3, max: 50 })
      .withMessage('用户名长度需在 3-50 个字符之间')
      .trim(),
    body('password')
      .isLength({ min: 6 })
      .withMessage('密码至少 6 位'),
    body('nickname')
      .notEmpty()
      .withMessage('昵称不能为空')
      .trim(),
    body('grade_level')
      .isInt({ min: 1, max: 6 })
      .withMessage('年级必须为 1-6 之间的整数'),
    body('avatar_color')
      .optional()
      .isString()
      .withMessage('头像颜色必须为字符串'),
  ],
  validateRequest,
  authController.createChild
);

// GET /api/auth/children — 获取儿童列表
router.get('/children', authenticate, requireParent(), authController.listChildren);

// PUT /api/auth/children/:id — 更新儿童账号（昵称/年级）
router.put('/children/:id', authenticate, requireParent(), authController.updateChild);

// DELETE /api/auth/children/:id — 删除儿童账号
router.delete('/children/:id', authenticate, requireParent(), authController.deleteChild);

// ============ 模式切换 ============
// POST /api/auth/switch/:childId — 家长切换至儿童模式
router.post('/switch/:childId', authenticate, requireParent(), authController.switchToChild);

export default router;

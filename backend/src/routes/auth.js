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

// ============ 个人注册 ============
// POST /api/auth/register （role: parent 默认 | child）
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
    body('role')
      .optional()
      .isIn(['parent', 'child'])
      .withMessage('角色只能是 parent 或 child'),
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

// ============ 绑定码机制 ============

// POST /api/auth/bind — 家长绑定已有孩子（用户名+绑定码）
router.post('/bind', authenticate, requireParent(), authController.bindChild);

// GET /api/auth/children/:id/bind-code — 家长查看孩子绑定码
router.get('/children/:id/bind-code', authenticate, requireParent(), authController.getChildBindCode);

// POST /api/auth/children/:id/reset-bind-code — 家长重置孩子绑定码
router.post('/children/:id/reset-bind-code', authenticate, requireParent(), authController.resetChildBindCode);

// GET /api/auth/my-bind-code — 孩子查看自己的绑定码
router.get('/my-bind-code', authenticate, authController.getMyBindCode);

// POST /api/auth/my-bind-code/reset — 孩子重置自己的绑定码
router.post('/my-bind-code/reset', authenticate, authController.resetMyBindCode);

// POST /api/auth/verify-password — 密码验证（儿童模式切回家长用，传家长备份token）
router.post('/verify-password', authenticate, authController.verifyPassword);

// POST /api/auth/reset-password — 自助重置密码（用户名 + 绑定儿童昵称）
router.post(
  '/reset-password',
  [
    body('username')
      .isLength({ min: 3, max: 50 })
      .withMessage('用户名长度需在 3-50 个字符之间')
      .trim(),
    body('child_nickname')
      .notEmpty()
      .withMessage('绑定儿童昵称不能为空')
      .isLength({ max: 50 })
      .withMessage('绑定儿童昵称最多 50 个字符')
      .trim(),
    body('new_password')
      .isLength({ min: 6 })
      .withMessage('新密码至少 6 位'),
  ],
  validateRequest,
  authController.resetPassword
);

// ============ 模式切换 ============
// POST /api/auth/switch/:childId — 家长切换至儿童模式
router.post('/switch/:childId', authenticate, requireParent(), authController.switchToChild);

// ============ 微信小程序登录 ============

// POST /api/auth/wx/login — wx.login code 换登录态（已绑定直接登录，未绑定返回绑定票据）
router.post(
  '/wx/login',
  [body('code').notEmpty().withMessage('code 不能为空').trim()],
  validateRequest,
  authController.wxLogin
);

// POST /api/auth/wx/bind — 首次绑定已有账号（绑定票据 + 用户名密码）
router.post(
  '/wx/bind',
  [
    body('bind_ticket').notEmpty().withMessage('绑定票据不能为空'),
    body('username').notEmpty().withMessage('用户名不能为空').trim(),
    body('password').notEmpty().withMessage('密码不能为空'),
  ],
  validateRequest,
  authController.wxBind
);

// POST /api/auth/wx/unbind — 解除当前账号的微信绑定
router.post('/wx/unbind', authenticate, authController.wxUnbind);

export default router;

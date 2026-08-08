// 徽章路由（列表 + 家长自定义 CRUD）
import { Router } from 'express';
import { param } from 'express-validator';
import { authenticate } from '../middleware/auth.js';
import { validateRequest } from '../middleware/validator.js';
import { listBadges, createBadge, updateBadge, deleteBadge } from '../controllers/badgeController.js';

const router = Router();
router.use(authenticate);

router.get('/', listBadges);
router.post('/', createBadge);
router.put('/:id', [param('id').isInt().withMessage('id 必须为整数')], validateRequest, updateBadge);
router.delete('/:id', [param('id').isInt().withMessage('id 必须为整数')], validateRequest, deleteBadge);

export default router;

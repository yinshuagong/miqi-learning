// 通知路由（家长端）
import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import { listNotifications, unreadCount, markRead, markAllRead } from '../controllers/notificationController.js';

const router = Router();
router.use(authenticate);

router.get('/', listNotifications);
router.get('/unread-count', unreadCount);
router.post('/read', markRead);
router.post('/read-all', markAllRead);

export default router;

// 操作日志路由（家长查看操作记录）
import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import { requireParent } from '../middleware/role.js';
import auditController from '../controllers/auditController.js';

const router = Router();

// GET /api/audit-logs — 家长自己的操作日志
router.get('/', authenticate, requireParent(), auditController.listAuditLogs);

export default router;

// 每日签到路由
// 挂载路径：/api/checkin
//
//   GET  /api/checkin/status  今日签到状态 + 连续天数 + 本月日历
//   POST /api/checkin         今日签到（仅儿童）

import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import { requireChild } from '../middleware/role.js';
import checkinController from '../controllers/checkinController.js';

const router = Router();

router.get('/status', authenticate, requireChild(), checkinController.getCheckinStatus);
router.post('/', authenticate, requireChild(), checkinController.doCheckin);

export default router;

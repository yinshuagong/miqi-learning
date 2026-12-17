// 科目路由
// 挂载路径：/api/subjects
//
// 端点概览：
//   GET /api/subjects  科目列表（id / name / icon / sort_order）

import { Router } from 'express';
import { authenticate } from '../middleware/auth.js';
import subjectController from '../controllers/subjectController.js';

const router = Router();

// 需要登录：页面数据接口统一鉴权
router.get('/', authenticate, subjectController.listSubjects);

export default router;

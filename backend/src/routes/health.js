// 健康检查路由
// 用于负载均衡器、容器编排、监控系统探测服务存活状态

import { Router } from 'express';

const router = Router();

/**
 * GET /api/health
 * 健康检查端点
 * 返回服务状态、当前时间戳和进程运行时长
 */
router.get('/', (req, res) => {
  res.json({
    success: true,
    data: {
      status: 'ok',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(), // 进程已运行秒数
    },
  });
});

export default router;

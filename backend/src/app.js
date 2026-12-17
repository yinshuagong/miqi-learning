// Express 应用主文件
// 配置全局中间件、挂载路由、注册错误处理

import express from 'express';
import compression from 'compression';
import helmet from 'helmet';
import cors from 'cors';
import morgan from 'morgan';
import path from 'path';
import { fileURLToPath } from 'url';

import healthRouter from './routes/health.js';
import authRouter from './routes/auth.js';
import taskRouter from './routes/tasks.js';
import habitRouter from './routes/habits.js';
import checkinRouter from './routes/checkins.js';
import wrongQuestionRouter from './routes/wrongQuestions.js';
import reportRouter from './routes/reports.js';
import petRouter from './routes/pet.js';
import questionRouter from './routes/questions.js';
import subjectRouter from './routes/subjects.js';
import rewardRouter from './routes/rewards.js';
import reviewRouter from './routes/reviews.js';
import auditLogRouter from './routes/auditLogs.js';
import pointRouter from './routes/points.js';
import badgeRouter from './routes/badges.js';
import notificationRouter from './routes/notifications.js';
import reminderRouter from './routes/reminders.js';
import { notFoundHandler, errorHandler } from './middleware/errorHandler.js';

// 获取当前模块的文件路径（ES 模块中没有 __dirname）
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * 创建 Express 应用实例
 */
const app = express();

// ============ 全局中间件 ============

// helmet：设置安全相关的 HTTP 头，防止常见 Web 漏洞
// CSP 收紧（2026-12-18，审查 P1 #6）：
//   - 内联 <script> 已抽成文件（js/pages/login.js、js/utils/pwa.js），
//     HTML 上的 onclick/onsubmit 已改为 addEventListener / 事件委托，
//     所以 script-src 与 script-src-attr 都不再放行 'unsafe-inline'；
//   - style-src 沿用 helmet 默认（含 'unsafe-inline'）：页面仍有内联 <style> 与 style="" 属性；
//   - 回归保护：test/e2e/csp-smoke.mjs 会用真实 CSP 头加载页面并点击交互。
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        scriptSrc: ["'self'"],
        scriptSrcAttr: ["'none'"],
        // 关键：必须禁用 upgrade-insecure-requests！
        // 它会强制浏览器把所有 http:// 请求升级为 https://，
        // 局域网 IP（如 http://192.168.0.109:3000）访问时全部请求会 SSL 失败导致登录卡死
        upgradeInsecureRequests: null,
      },
    },
  })
);

// cors：跨域资源共享配置，origin 从环境变量 CORS_ORIGIN 读取
// 支持多个来源（逗号分隔），未配置时默认允许所有来源
app.use(
  cors({
    origin: process.env.CORS_ORIGIN
      ? process.env.CORS_ORIGIN.split(',').map((o) => o.trim())
      : true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true,
  })
);

// 解析 JSON 请求体，限制大小为 10mb（学习内容可能包含图片 base64）
app.use(express.json({ limit: '10mb' }));

// gzip 压缩响应（静态资源+API，显著提升移动端加载速度）
app.use(compression());

// 解析 URL 编码的请求体
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// morgan：HTTP 请求日志，开发环境用 dev 格式，生产环境用 combined 格式
app.use(
  morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev')
);

// 静态文件服务：托管前端构建产物
// 前端目录位于 backend 同级的 frontend 文件夹
// 静态文件：协商缓存（ETag/Last-Modified），确保更新后客户端自动拉到新版
app.use(
  express.static(path.join(__dirname, '..', '..', 'frontend'), {
    setHeaders: (res) => {
      res.setHeader('Cache-Control', 'no-cache');
    },
  })
);

// favicon：返回 204 空响应，避免浏览器请求 /favicon.ico 产生 404 噪音
app.get('/favicon.ico', (req, res) => res.status(204).end());

// ============ 路由挂载 ============

// 健康检查路由
app.use('/api/health', healthRouter);

// --- 以下路由为占位，后续按模块逐步添加 ---

// 认证路由（注册、登录、登出、获取当前用户、儿童账号管理、模式切换）
app.use('/api/auth', authRouter);

// 用户路由（用户信息管理）
// app.use('/api/users', userRouter);

// 任务路由（学习任务管理、完成任务领积分）
app.use('/api/tasks', taskRouter);

// 习惯路由（习惯打卡、统计、徽章解锁）
app.use('/api/habits', habitRouter);

// 每日签到路由（今日签到 + 连续签到奖励 + 签到日历）
app.use('/api/checkin', checkinRouter);

// 错题路由（错题管理、复习提醒、订正、CSV 导出）
app.use('/api/wrong-questions', wrongQuestionRouter);

// 学习报告路由（每日/每周报告、错题统计、薄弱知识点分析）
app.use('/api/reports', reportRouter);

// 宠物路由（宠物状态、喂食、互动、商城购买、装扮装备）
app.use('/api/pet', petRouter);

// 题库路由（题目查询、答题提交、自动判分）
app.use('/api/questions', questionRouter);

// 科目路由（科目列表：前端科目中文名的唯一来源）
app.use('/api/subjects', subjectRouter);

// 奖励路由（家长自定义积分兑换奖励：创建/编辑/删除、儿童兑换、家长兑现）
app.use('/api/rewards', rewardRouter);

// 审核路由（家长审核孩子的任务完成/习惯打卡）
app.use('/api/reviews', reviewRouter);

// 操作日志路由（家长查看操作记录）
app.use('/api/audit-logs', auditLogRouter);

// 积分明细路由（儿童查自己，家长查孩子）
app.use('/api/points', pointRouter);

// 徽章路由（列表 + 家长自定义徽章 CRUD）
app.use('/api/badges', badgeRouter);

// 通知路由（家长端：审核提醒）
app.use('/api/notifications', notificationRouter);

// 小爱音箱提醒路由（家长管理提醒规则和投递记录）
app.use('/api/reminders', reminderRouter);

// 学习记录路由（孩子答题记录）
// app.use('/api/records', recordRouter);

// 奖励路由（积分、勋章等）
// app.use('/api/rewards', rewardRouter);

// ============ 错误处理 ============

// 404 处理（无匹配路由时触发）
app.use(notFoundHandler);

// 统一错误处理中间件（必须最后注册）
app.use(errorHandler);

export default app;

// 服务启动入口文件
// 负责启动前的数据库连接检查、HTTP 服务监听和优雅关闭

import app from './app.js';
import { testConnection, pool } from './config/database.js';
import { startReminderWorker, stopReminderWorker } from './services/reminderService.js';

// 从环境变量读取端口，默认 3000
const PORT = parseInt(process.env.PORT || '3000', 10);

// 保存 HTTP 服务器实例，用于优雅关闭
let server;

/**
 * 启动服务
 * 启动前先测试数据库连接，确保数据库可达后再监听端口
 */
const startServer = async () => {
  try {
    // 1. 测试数据库连接
    console.log('[server] 正在测试数据库连接...');
    await testConnection();

    // 2. 启动 HTTP 服务监听
    server = app.listen(PORT, () => {
      console.log(`[server] 🚀 米奇学习大闯关后端服务已启动`);
      console.log(`[server] 监听端口: ${PORT}`);
      console.log(`[server] 运行环境: ${process.env.NODE_ENV || 'development'}`);
      console.log(`[server] 健康检查: http://localhost:${PORT}/api/health`);
      startReminderWorker();
    });
  } catch (err) {
    console.error('[server] 服务启动失败:', err.message);
    console.error('[server] 请检查数据库配置和网络连接后重试');
    process.exit(1);
  }
};

/**
 * 优雅关闭服务
 * 收到终止信号时，先停止接受新连接，等待进行中的请求完成，
 * 再关闭数据库连接池，最后退出进程
 */
const gracefulShutdown = async (signal) => {
  console.log(`\n[server] 收到 ${signal} 信号，开始优雅关闭...`);

  // 关闭 HTTP 服务器，停止接受新连接
  if (server) {
    server.close(async () => {
      console.log('[server] HTTP 服务器已关闭');

      try {
        await stopReminderWorker();
      } catch (err) {
        console.error('[server] 停止提醒调度时出错:', err.message);
      }

      // 关闭数据库连接池
      try {
        await pool.end();
        console.log('[server] 数据库连接池已关闭');
      } catch (err) {
        console.error('[server] 关闭数据库连接池时出错:', err.message);
      }

      console.log('[server] 服务已安全关闭，进程退出');
      process.exit(0);
    });

    // 如果 10 秒内未能完成关闭，强制退出
    setTimeout(() => {
      console.error('[server] 优雅关闭超时，强制退出进程');
      process.exit(1);
    }, 10000);
  } else {
    process.exit(0);
  }
};

// 注册进程信号监听
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

// 捕获未处理的 Promise 拒绝，避免进程静默崩溃
process.on('unhandledRejection', (reason, promise) => {
  console.error('[server] 未处理的 Promise 拒绝:', reason);
});

// 捕获未捕获的同步异常
process.on('uncaughtException', (err) => {
  console.error('[server] 未捕获的异常:', err);
  // 发生未捕获异常时，安全起见触发优雅关闭
  gracefulShutdown('uncaughtException');
});

// 启动服务
startServer();

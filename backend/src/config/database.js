// 数据库连接配置文件
// 使用 pg.Pool 创建 PostgreSQL 连接池

import pg from 'pg';
import dotenv from 'dotenv';

// 加载环境变量（如果在开发环境直接运行未通过 dotenv preload 也能工作）
dotenv.config();

const { Pool } = pg;

/**
 * 创建 PostgreSQL 连接池
 * 所有连接参数从环境变量读取，未设置时使用合理默认值
 */
const pool = new Pool({
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '5432', 10),
  database: process.env.DB_NAME || 'miqi',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || 'postgres',
  // 连接池大小，默认 10
  max: parseInt(process.env.DB_POOL_MAX || '10', 10),
  // 空闲连接超时（毫秒），默认 30 秒
  idleTimeoutMillis: parseInt(process.env.DB_IDLE_TIMEOUT || '30000', 10),
  // 连接建立超时（毫秒），默认 5 秒
  connectionTimeoutMillis: parseInt(process.env.DB_CONNECT_TIMEOUT || '5000', 10),
});

// 监听连接池错误，避免进程崩溃
pool.on('error', (err) => {
  console.error('[database] 连接池发生意外错误:', err);
});

/**
 * 执行 SQL 查询的辅助函数
 * @param {string} text - SQL 语句
 * @param {Array} params - 参数数组
 * @returns {Promise<import('pg').QueryResult>}
 */
export const query = async (text, params) => {
  return pool.query(text, params);
};

/**
 * 测试数据库连接是否正常
 * 在服务启动时调用，确保数据库可达
 * @returns {Promise<boolean>} 连接成功返回 true，失败抛出错误
 */
export const testConnection = async () => {
  let client;
  try {
    client = await pool.connect();
    const result = await client.query('SELECT NOW() as now');
    console.log('[database] 数据库连接成功，服务器时间:', result.rows[0].now);
    return true;
  } catch (err) {
    console.error('[database] 数据库连接失败:', err.message);
    throw err;
  } finally {
    if (client) {
      client.release();
    }
  }
};

export { pool };
export default pool;

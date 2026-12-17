// 认证中间件
// 负责验证 JWT Token 并将用户信息挂载到 req.user
//
// 除验签外，每次请求还会查一次 users 表校验：
//   1. is_active —— 被停用的账号旧 token 立即不可用（此前要等 7 天自然过期）
//   2. token_version —— 自助重置密码时自增，旧 token 立即失效（此前同样要等过期）
// 单进程 + 家庭级并发下每请求一次按主键查询的开销可忽略。

import jwt from 'jsonwebtoken';
import { query } from '../config/database.js';

/** 统一构造 401 响应 */
const unauthorized = (res, code, message) => res.status(401).json({
  success: false,
  error: { code, message },
});

/**
 * JWT 认证中间件
 * 从 Authorization header 提取 Bearer token 进行验证
 * 验证成功后将用户信息挂到 req.user；失败返回 401
 *
 * @param {import('express').Request} req - Express 请求对象
 * @param {import('express').Response} res - Express 响应对象
 * @param {import('express').NextFunction} next - 下一个中间件
 */
export const authenticate = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    // 检查 Authorization header 是否存在
    if (!authHeader) {
      return unauthorized(res, 'MISSING_TOKEN', '未提供认证令牌，请在请求头中携带 Authorization: Bearer <token>');
    }

    // 解析 Bearer token
    const parts = authHeader.split(' ');
    if (parts.length !== 2 || parts[0] !== 'Bearer') {
      return unauthorized(res, 'INVALID_TOKEN_FORMAT', '认证令牌格式错误，正确格式为: Bearer <token>');
    }

    const token = parts[1];

    // 从环境变量读取 JWT 密钥
    const secret = process.env.JWT_SECRET;
    if (!secret) {
      console.error('[auth] JWT_SECRET 环境变量未设置');
      return res.status(500).json({
        success: false,
        error: {
          code: 'SERVER_CONFIG_ERROR',
          message: '服务器认证配置错误',
        },
      });
    }

    // 验证 token（签名 / 过期）
    const decoded = jwt.verify(token, secret);

    // 查库校验账号状态与 token 版本
    let rows;
    try {
      const result = await query(
        'SELECT is_active, token_version FROM users WHERE id = $1',
        [decoded.id]
      );
      rows = result.rows;
    } catch (dbErr) {
      // 查库失败不能当成「token 无效」：否则数据库抖动会把所有在线用户踢下线
      console.error('[auth] 校验账号状态失败:', dbErr.message);
      return res.status(503).json({
        success: false,
        error: {
          code: 'AUTH_UNAVAILABLE',
          message: '服务暂时不可用，请稍后重试',
        },
      });
    }

    const account = rows[0];
    if (!account || !account.is_active) {
      return unauthorized(res, 'ACCOUNT_DISABLED', '账号不存在或已停用，请重新登录');
    }

    // 旧 token（本机制上线前签发）没有 tv 字段，按 0 处理
    const tokenVersion = Number.isInteger(decoded.tv) ? decoded.tv : 0;
    if (tokenVersion !== account.token_version) {
      return unauthorized(res, 'TOKEN_REVOKED', '登录状态已失效，请重新登录');
    }

    // 将解码后的用户信息挂到 req.user
    req.user = decoded;

    next();
  } catch (err) {
    // 区分 token 过期与无效 token
    if (err.name === 'TokenExpiredError') {
      return unauthorized(res, 'TOKEN_EXPIRED', '认证令牌已过期，请重新登录');
    }

    if (err.name === 'JsonWebTokenError') {
      return unauthorized(res, 'INVALID_TOKEN', '认证令牌无效');
    }

    // 其他未知错误
    console.error('[auth] 认证过程发生未知错误:', err);
    return unauthorized(res, 'AUTH_ERROR', '认证失败');
  }
};

export default authenticate;

// 认证中间件
// 负责验证 JWT Token 并将用户信息挂载到 req.user

import jwt from 'jsonwebtoken';

/**
 * JWT 认证中间件
 * 从 Authorization header 提取 Bearer token 进行验证
 * 验证成功后将用户信息挂到 req.user；失败返回 401
 *
 * @param {import('express').Request} req - Express 请求对象
 * @param {import('express').Response} res - Express 响应对象
 * @param {import('express').NextFunction} next - 下一个中间件
 */
export const authenticate = (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;

    // 检查 Authorization header 是否存在
    if (!authHeader) {
      return res.status(401).json({
        success: false,
        error: {
          code: 'MISSING_TOKEN',
          message: '未提供认证令牌，请在请求头中携带 Authorization: Bearer <token>',
        },
      });
    }

    // 解析 Bearer token
    const parts = authHeader.split(' ');
    if (parts.length !== 2 || parts[0] !== 'Bearer') {
      return res.status(401).json({
        success: false,
        error: {
          code: 'INVALID_TOKEN_FORMAT',
          message: '认证令牌格式错误，正确格式为: Bearer <token>',
        },
      });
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

    // 验证 token
    const decoded = jwt.verify(token, secret);

    // 将解码后的用户信息挂到 req.user
    req.user = decoded;

    next();
  } catch (err) {
    // 区分 token 过期与无效 token
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({
        success: false,
        error: {
          code: 'TOKEN_EXPIRED',
          message: '认证令牌已过期，请重新登录',
        },
      });
    }

    if (err.name === 'JsonWebTokenError') {
      return res.status(401).json({
        success: false,
        error: {
          code: 'INVALID_TOKEN',
          message: '认证令牌无效',
        },
      });
    }

    // 其他未知错误
    console.error('[auth] 认证过程发生未知错误:', err);
    return res.status(401).json({
      success: false,
      error: {
        code: 'AUTH_ERROR',
        message: '认证失败',
      },
    });
  }
};

export default authenticate;

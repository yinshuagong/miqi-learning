// 统一错误处理中间件
// 定义自定义错误类并提供统一的错误响应格式

/**
 * 应用错误基类
 * 所有自定义错误都应继承此类
 */
export class AppError extends Error {
  /**
   * @param {string} message - 错误信息
   * @param {number} statusCode - HTTP 状态码
   * @param {string} code - 错误代码（供前端识别错误类型）
   */
  constructor(message, statusCode = 500, code = 'APP_ERROR') {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = true; // 标记为可预期的操作错误（区别于编程 bug）
    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * 数据验证错误（400 Bad Request）
 * 用于请求参数校验失败的场景
 */
export class ValidationError extends AppError {
  constructor(message = '请求数据验证失败', code = 'VALIDATION_ERROR', details = null) {
    super(message, 400, code);
    this.name = 'ValidationError';
    this.details = details; // 可选的详细错误信息
  }
}

/**
 * 认证错误（401 Unauthorized）
 * 用于未登录或 token 无效的场景
 */
export class AuthError extends AppError {
  constructor(message = '认证失败，请重新登录', code = 'AUTH_ERROR') {
    super(message, 401, code);
    this.name = 'AuthError';
  }
}

/**
 * 权限错误（403 Forbidden）
 * 用于已登录但无权访问的场景
 */
export class ForbiddenError extends AppError {
  constructor(message = '权限不足，禁止访问', code = 'FORBIDDEN') {
    super(message, 403, code);
    this.name = 'ForbiddenError';
  }
}

/**
 * 资源未找到错误（404 Not Found）
 * 用于请求的资源不存在的场景
 */
export class NotFoundError extends AppError {
  constructor(message = '请求的资源不存在', code = 'NOT_FOUND') {
    super(message, 404, code);
    this.name = 'NotFoundError';
  }
}

/**
 * 统一错误处理中间件
 * 必须放在所有路由之后，作为最后一个中间件使用
 *
 * 响应格式：
 * {
 *   success: false,
 *   error: { code, message }
 * }
 *
 * @param {Error} err - 错误对象
 * @param {import('express').Request} req - Express 请求对象
 * @param {import('express').Response} res - Express 响应对象
 * @param {import('express').NextFunction} next - 下一个中间件（Express 错误处理中间件签名要求）
 */
// eslint-disable-next-line no-unused-vars
export const errorHandler = (err, req, res, next) => {
  // 默认错误信息
  let statusCode = 500;
  let code = 'INTERNAL_SERVER_ERROR';
  let message = '服务器内部错误';
  let details = undefined;

  // 如果是自定义 AppError，使用其携带的状态码和错误信息
  if (err instanceof AppError) {
    statusCode = err.statusCode;
    code = err.code;
    message = err.message;
    details = err.details;
  } else if (err.name === 'ValidationError') {
    // 兼容其他库（如 joi）抛出的 ValidationError
    statusCode = 400;
    code = 'VALIDATION_ERROR';
    message = err.message;
  }

  // 开发环境打印完整错误堆栈，便于调试
  if (process.env.NODE_ENV !== 'production') {
    console.error('[errorHandler]', err.stack || err);
  } else {
    // 生产环境仅记录非操作型错误的堆栈
    if (!err.isOperational) {
      console.error('[errorHandler] 非预期错误:', err);
    }
  }

  // 构造统一错误响应
  const errorResponse = {
    success: false,
    error: {
      code,
      message,
    },
  };

  // 开发环境附带错误堆栈，方便前端调试
  if (process.env.NODE_ENV !== 'production') {
    errorResponse.error.stack = err.stack;
  }

  // 如果有详细错误信息（如字段级校验错误），一并返回
  if (details) {
    errorResponse.error.details = details;
  }

  res.status(statusCode).json(errorResponse);
};

/**
 * 404 处理中间件
 * 当没有路由匹配时触发，放在路由之后、errorHandler 之前
 */
// eslint-disable-next-line no-unused-vars
export const notFoundHandler = (req, res, next) => {
  res.status(404).json({
    success: false,
    error: {
      code: 'ROUTE_NOT_FOUND',
      message: `路径 ${req.method} ${req.originalUrl} 不存在`,
    },
  });
};

export default errorHandler;

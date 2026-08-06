// 请求参数校验中间件
// 基于 express-validator 封装，统一处理校验结果

import { validationResult } from 'express-validator';

/**
 * 请求校验中间件
 * 配合 express-validator 的校验链使用，放在所有校验链之后
 * 检查 validationResult，有错误则返回 422 + 错误详情数组
 *
 * 响应格式（校验失败时）：
 * {
 *   success: false,
 *   error: {
 *     code: 'VALIDATION_ERROR',
 *     message: '请求数据校验失败',
 *     details: [ { field, message }, ... ]
 *   }
 * }
 *
 * @example
 * import { body } from 'express-validator';
 * import { validateRequest } from '../middleware/validator.js';
 *
 * router.post('/login',
 *   body('username').notEmpty().withMessage('用户名不能为空'),
 *   body('password').isLength({ min: 6 }).withMessage('密码至少 6 位'),
 *   validateRequest,
 *   loginHandler
 * );
 *
 * @param {import('express').Request} req - Express 请求对象
 * @param {import('express').Response} res - Express 响应对象
 * @param {import('express').NextFunction} next - 下一个中间件
 */
export const validateRequest = (req, res, next) => {
  const errors = validationResult(req);

  if (!errors.isEmpty()) {
    // 将校验错误转换为统一的详情格式
    const details = errors.array().map((err) => ({
      field: err.path || err.param || err.location,
      message: err.msg,
      value: err.value,
      location: err.location,
    }));

    return res.status(422).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: '请求数据校验失败',
        details,
      },
    });
  }

  // 校验通过，继续后续处理
  next();
};

export default validateRequest;

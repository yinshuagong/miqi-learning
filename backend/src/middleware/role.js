// 角色权限中间件
// 基于用户角色进行访问控制

/**
 * 角色权限校验中间件工厂函数
 * 返回一个中间件，检查 req.user.role 是否在允许的角色列表中
 *
 * @param {...string} roles - 允许访问的角色名称列表
 * @returns {import('express').RequestHandler} Express 中间件
 *
 * @example
 * // 仅允许 parent 和 admin 角色访问
 * router.delete('/tasks/:id', authenticate, requireRole('parent', 'admin'), deleteTask);
 */
export const requireRole = (...roles) => {
  return (req, res, next) => {
    // 确保 authenticate 中间件已执行（req.user 应已挂载）
    if (!req.user) {
      return res.status(401).json({
        success: false,
        error: {
          code: 'UNAUTHORIZED',
          message: '未认证，请先登录',
        },
      });
    }

    // 检查用户角色是否在允许列表中
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        error: {
          code: 'FORBIDDEN',
          message: `权限不足，当前角色「${req.user.role}」无权访问此资源`,
        },
      });
    }

    next();
  };
};

/**
 * 便捷函数：要求用户角色为 parent（家长）
 */
export const requireParent = () => requireRole('parent');

/**
 * 便捷函数：要求用户角色为 child（孩子）
 */
export const requireChild = () => requireRole('child');

export default requireRole;

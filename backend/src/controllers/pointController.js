// 积分明细控制器
// GET /api/points/ledger — 儿童查自己，家长查指定孩子（child_id）

import { pool } from '../config/database.js';
import { ForbiddenError, ValidationError } from '../middleware/errorHandler.js';

export const getLedger = async (req, res, next) => {
  try {
    const { role, id: userId } = req.user;
    const { child_id: childIdParam, limit = 500 } = req.query;

    let childId;
    if (role === 'parent') {
      childId = parseInt(childIdParam, 10);
      if (!childId || Number.isNaN(childId)) {
        throw new ValidationError('家长查询积分明细必须指定 child_id');
      }
      // 校验归属：该儿童必须绑定在当前家长名下
      const bind = await pool.query(
        'SELECT 1 FROM parent_children WHERE parent_id = $1 AND child_id = $2',
        [userId, childId]
      );
      if (bind.rows.length === 0) {
        throw new ForbiddenError('该儿童不在您的绑定列表中');
      }
    } else {
      childId = userId;
    }

    const n = Math.min(parseInt(limit, 10) || 50, 200);

    const ledger = await pool.query(
      `SELECT id, change_amount, balance_after, source_type, description, created_at
       FROM point_ledger
       WHERE child_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT $2`,
      [childId, n]
    );

    const info = await pool.query(
      'SELECT points FROM users WHERE id = $1',
      [childId]
    );

    res.json({
      success: true,
      data: {
        child_id: childId,
        total_points: info.rows[0]?.points ?? 0,
        entries: ledger.rows,
      },
    });
  } catch (err) {
    next(err);
  }
};

export default { getLedger };

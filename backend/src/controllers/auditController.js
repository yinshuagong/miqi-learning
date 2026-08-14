// 操作日志控制器：家长查看自己的操作记录
import { pool } from '../config/database.js';

/**
 * GET /api/audit-logs?limit=50&action=approve
 * 家长查看自己的操作日志（按时间倒序）
 */
export const listAuditLogs = async (req, res, next) => {
  try {
    const limit = Math.min(parseInt(req.query.limit, 10) || 50, 200);
    const { action, target_type } = req.query;
    const conditions = ['actor_id = $1'];
    const params = [req.user.id];
    let p = 2;
    if (action) {
      conditions.push(`action = $${p}`);
      params.push(action);
      p += 1;
    }
    if (target_type) {
      conditions.push(`target_type = $${p}`);
      params.push(target_type);
      p += 1;
    }
    const result = await pool.query(
      `SELECT id, actor_id, actor_name, action, target_type, target_id, detail, created_at
       FROM audit_logs
       WHERE ${conditions.join(' AND ')}
       ORDER BY created_at DESC, id DESC
       LIMIT $${p}`,
      [...params, limit]
    );
    res.json({ success: true, data: { logs: result.rows } });
  } catch (err) {
    next(err);
  }
};

export default { listAuditLogs };

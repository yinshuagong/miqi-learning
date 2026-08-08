// 通知控制器（家长端）
// GET /api/notifications — 家长的通知列表（分页）
// GET /api/notifications/unread-count — 未读数
// POST /api/notifications/read — 标记已读 {ids:[]}
// POST /api/notifications/read-all — 全部已读

import { pool } from '../config/database.js';

/** GET /api/notifications?limit=20 */
export const listNotifications = async (req, res, next) => {
  try {
    if (req.user.role !== 'parent') {
      return res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: '仅家长可查看通知' } });
    }
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 50);
    const result = await pool.query(
      `SELECT n.id, n.type, n.content, n.related_id, n.is_read, n.created_at,
              u.nickname AS child_name
       FROM notifications n
       LEFT JOIN users u ON u.id = n.child_id
       WHERE n.parent_id = $1
       ORDER BY n.created_at DESC, n.id DESC
       LIMIT $2`,
      [req.user.id, limit]
    );
    res.json({ success: true, data: { notifications: result.rows } });
  } catch (err) {
    next(err);
  }
};

/** GET /api/notifications/unread-count */
export const unreadCount = async (req, res, next) => {
  try {
    if (req.user.role !== 'parent') {
      return res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: '仅家长可查看通知' } });
    }
    const result = await pool.query(
      'SELECT COUNT(*)::int AS count FROM notifications WHERE parent_id = $1 AND is_read = false',
      [req.user.id]
    );
    res.json({ success: true, data: { count: result.rows[0].count } });
  } catch (err) {
    next(err);
  }
};

/** POST /api/notifications/read  body: { ids: [1,2,3] } */
export const markRead = async (req, res, next) => {
  try {
    if (req.user.role !== 'parent') {
      return res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: '仅家长可操作通知' } });
    }
    const { ids } = req.body || {};
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'ids 必须是非空数组' } });
    }
    await pool.query(
      'UPDATE notifications SET is_read = true WHERE parent_id = $1 AND id = ANY($2::int[])',
      [req.user.id, ids]
    );
    res.json({ success: true, data: { updated: ids.length } });
  } catch (err) {
    next(err);
  }
};

/** POST /api/notifications/read-all */
export const markAllRead = async (req, res, next) => {
  try {
    if (req.user.role !== 'parent') {
      return res.status(403).json({ success: false, error: { code: 'FORBIDDEN', message: '仅家长可操作通知' } });
    }
    const result = await pool.query(
      'UPDATE notifications SET is_read = true WHERE parent_id = $1 AND is_read = false',
      [req.user.id]
    );
    res.json({ success: true, data: { updated: result.rowCount } });
  } catch (err) {
    next(err);
  }
};

export default { listNotifications, unreadCount, markRead, markAllRead };

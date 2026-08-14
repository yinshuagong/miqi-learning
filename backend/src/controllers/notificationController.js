// 通知控制器（家长端）
// GET /api/notifications — 家长的通知列表（分页）
// GET /api/notifications/unread-count — 未读数
// POST /api/notifications/read — 标记已读 {ids:[]}
// POST /api/notifications/read-all — 全部已读

import { pool } from '../config/database.js';

/** GET /api/notifications?limit=20（家长查孩子通知 / 儿童查自己） */
export const listNotifications = async (req, res, next) => {
  try {
    const limit = Math.min(parseInt(req.query.limit, 10) || 20, 50);
    const isParent = req.user.role === 'parent';
    const result = await pool.query(
      `SELECT n.id, n.type, n.content, n.related_id, n.is_read, n.created_at,
              u.nickname AS child_name
       FROM notifications n
       LEFT JOIN users u ON u.id = n.child_id
       WHERE ${isParent ? 'n.parent_id = $1' : 'n.child_id = $1 AND n.parent_id IS NULL'}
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
    const isParent = req.user.role === 'parent';
    const result = await pool.query(
      `SELECT COUNT(*)::int AS count FROM notifications
       WHERE ${isParent ? 'parent_id = $1' : 'child_id = $1 AND parent_id IS NULL'} AND is_read = false`,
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
    const { ids } = req.body || {};
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ success: false, error: { code: 'VALIDATION_ERROR', message: 'ids 必须是非空数组' } });
    }
    const isParent = req.user.role === 'parent';
    await pool.query(
      `UPDATE notifications SET is_read = true
       WHERE ${isParent ? 'parent_id = $1' : 'child_id = $1 AND parent_id IS NULL'} AND id = ANY($2::int[])`,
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
    const isParent = req.user.role === 'parent';
    const result = await pool.query(
      `UPDATE notifications SET is_read = true
       WHERE ${isParent ? 'parent_id = $1' : 'child_id = $1 AND parent_id IS NULL'} AND is_read = false`,
      [req.user.id]
    );
    res.json({ success: true, data: { updated: result.rowCount } });
  } catch (err) {
    next(err);
  }
};

export default { listNotifications, unreadCount, markRead, markAllRead };

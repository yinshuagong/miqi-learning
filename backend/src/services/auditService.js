// 操作日志服务：记录谁在什么时间操作了什么（审核/习惯/任务增删改等）
import { pool } from '../config/database.js';

/**
 * 写入操作日志
 * @param {number} actorId   操作人 ID（家长）
 * @param {string} actorName 操作人昵称
 * @param {string} action    create | update | delete | approve | reject | revert
 * @param {string} targetType task | habit | review_task | review_habit
 * @param {number|null} targetId 目标记录 ID
 * @param {string} detail    操作描述
 */
export const logAudit = async (actorId, actorName, action, targetType, targetId = null, detail = '') => {
  try {
    await pool.query(
      `INSERT INTO audit_logs (actor_id, actor_name, action, target_type, target_id, detail)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [actorId, actorName || '家长', action, targetType, targetId, detail.slice(0, 300)]
    );
  } catch (err) {
    // 日志失败不影响主流程
    console.error('[audit] 写入操作日志失败:', err.message);
  }
};

export default { logAudit };

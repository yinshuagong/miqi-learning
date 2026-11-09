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

/**
 * 写入登录日志（含 IP / User-Agent，安全评估承诺留存 ≥6 个月）
 * 登录失败时 userId 可为 0（用户不存在），actorName 记尝试登录的用户名
 * @param {Object} param
 * @param {number} param.userId     用户 ID（未知传 0）
 * @param {string} param.actorName  用户名/昵称
 * @param {boolean} param.success   是否登录成功
 * @param {string} param.ip         客户端 IP
 * @param {string} param.ua         User-Agent
 * @param {string} param.detail     附加描述（如登录方式、失败原因）
 */
export const recordLogin = async ({ userId = 0, actorName = '', success, ip = '', ua = '', detail = '' }) => {
  try {
    await pool.query(
      `INSERT INTO audit_logs (actor_id, actor_name, action, target_type, target_id, detail)
       VALUES ($1, $2, $3, 'auth', NULL, $4)`,
      [
        userId,
        (actorName || '').slice(0, 50),
        success ? 'login' : 'login_failed',
        `${detail}; ip=${ip}; ua=${ua}`.slice(0, 300),
      ]
    );
  } catch (err) {
    // 日志失败不影响登录主流程
    console.error('[audit] 写入登录日志失败:', err.message);
  }
};

export default { logAudit, recordLogin };

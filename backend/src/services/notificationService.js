// 通知服务
// 儿童提交任务完成/习惯打卡(pending)时，自动通知绑定家长

import { pool } from '../config/database.js';

/**
 * 给孩子的所有绑定家长创建通知
 * @param {number} childId 发起操作的孩子
 * @param {string} type 通知类型（review=待审核）
 * @param {string} content 通知内容
 * @param {number|null} relatedId 关联记录 id
 * @param {object|null} client 可选事务连接
 */
export const runNotificationHook = async (client, operation) => {
  await client.query('SAVEPOINT miqi_notification');
  try {
    await operation();
    await client.query('RELEASE SAVEPOINT miqi_notification');
  } catch (err) {
    await client.query('ROLLBACK TO SAVEPOINT miqi_notification');
    await client.query('RELEASE SAVEPOINT miqi_notification');
    console.error('[notify] 通知写入失败:', err.message);
  }
};

export const notifyParents = async (childId, type, content, relatedId = null, client = null) => {
  const conn = client || pool;
  await conn.query(
    `INSERT INTO notifications (parent_id, child_id, type, content, related_id)
     SELECT parent_id, $1, $2, $3, $4 FROM parent_children WHERE child_id = $1`,
    [childId, type, content, relatedId]
  );
};

/**
 * 通知儿童（儿童端应用内通知）
 * 同时给儿童自己 + 其绑定家长各一条
 */
export const notifyChild = async (childId, type, content, relatedId = null, client = null) => {
  const conn = client || pool;
  await conn.query(
    `INSERT INTO notifications (parent_id, child_id, type, content, related_id)
     SELECT NULL::int, $1::int, $2::varchar, $3::varchar, $4::int
     UNION ALL
     SELECT parent_id, $1::int, $2::varchar, $3::varchar, $4::int FROM parent_children WHERE child_id = $1::int`,
    [childId, type, content, relatedId]
  );
};

export default { notifyParents, notifyChild, runNotificationHook };

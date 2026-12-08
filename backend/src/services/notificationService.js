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

/**
 * 只通知儿童本人（不插入家长行）
 *
 * 用于「家长发起、结果只对孩子有意义」的动作，例如审核通过/拒绝。
 * 不能用 notifyChild：它同时给每个绑定家长插一行，家长点完「通过」会
 * 立刻收到「家长通过了你的任务」，自己角标 +1 并弹提示。
 * 也不能用 notifyParents：家长看不到自己刚做完的事没有价值，孩子才是需要知道的。
 */
export const notifyChildOnly = async (childId, type, content, relatedId = null, client = null) => {
  const conn = client || pool;
  // notifications.content 是 VARCHAR(300)。习惯一次解锁多个徽章时文案可能超长，
  // 超长会让 INSERT 失败、再被 runNotificationHook 静默吞掉——正好是要修的问题本身。
  // 按码点截断，避免把 emoji 的代理对切开留下半个字符。
  const text = Array.from(String(content ?? '')).slice(0, 290).join('');
  await conn.query(
    `INSERT INTO notifications (parent_id, child_id, type, content, related_id)
     VALUES (NULL::int, $1::int, $2::varchar, $3::varchar, $4::int)`,
    [childId, type, text, relatedId]
  );
};

export default { notifyParents, notifyChild, notifyChildOnly, runNotificationHook };

// 积分服务
// 后端权威积分管理模块——所有积分变更必须通过此模块完成
// 使用数据库事务 + 行锁（FOR UPDATE）保证原子性和并发安全
//
// 核心设计原则：
//   1. 积分数字以后端数据库为准，前端传入的积分值一律不信任
//   2. 所有变更在事务中执行，配合 SELECT ... FOR UPDATE 行锁防止并发丢失更新
//   3. awardPoints / deductPoints 支持传入外部 client 参与已有事务（嵌套场景）

import { pool } from '../config/database.js';
import { NotFoundError, ValidationError } from '../middleware/errorHandler.js';

/**
 * 查询儿童当前积分
 *
 * @param {number} childId - 儿童用户 ID
 * @returns {Promise<number>} 当前积分余额
 * @throws {NotFoundError} 用户不存在或不是儿童角色
 */
export const getPoints = async (childId) => {
  const result = await pool.query(
    'SELECT points FROM users WHERE id = $1 AND role = $2',
    [childId, 'child']
  );

  if (result.rows.length === 0) {
    throw new NotFoundError('儿童用户不存在', 'CHILD_NOT_FOUND');
  }

  return result.rows[0].points;
};

/**
 * 给儿童发放积分（原子操作）
 *
 * 当传入 client 时，复用外部事务（不自行 BEGIN/COMMIT），由调用方统一提交或回滚；
 * 当不传 client 时，自行管理事务生命周期。
 *
 * @param {number} childId - 儿童用户 ID
 * @param {number} points - 发放的积分数（必须为正整数）
 * @param {string} [description=''] - 积分变更描述（审计用，当前仅日志）
 * @param {import('pg').PoolClient} [client=null] - 可选的外部事务客户端
 * @returns {Promise<number>} 发放后的总积分
 * @throws {ValidationError} 积分数无效
 * @throws {NotFoundError} 儿童用户不存在
 */
export const awardPoints = async (childId, points, description = '', client = null, sourceType = 'other') => {
  // 参数校验：积分必须为正整数
  if (!Number.isInteger(points) || points <= 0) {
    throw new ValidationError('发放积分必须为正整数', 'INVALID_POINTS');
  }

  // 判断是否由本函数管理事务
  const selfManaged = !client;
  const conn = client || (await pool.connect());

  try {
    if (selfManaged) {
      await conn.query('BEGIN');
    }

    // 行锁：防止并发场景下两个请求同时读到旧值导致积分丢失
    const result = await conn.query(
      'SELECT points FROM users WHERE id = $1 AND role = $2 FOR UPDATE',
      [childId, 'child']
    );

    if (result.rows.length === 0) {
      throw new NotFoundError('儿童用户不存在', 'CHILD_NOT_FOUND');
    }

    const currentPoints = result.rows[0].points;
    const newPoints = currentPoints + points;

    await conn.query(
      'UPDATE users SET points = $1, updated_at = NOW() WHERE id = $2',
      [newPoints, childId]
    );

    // 写入积分流水（同一事务）
    await conn.query(
      `INSERT INTO point_ledger (child_id, change_amount, balance_after, source_type, description)
       VALUES ($1, $2, $3, $4, $5)`,
      [childId, points, newPoints, sourceType, description.slice(0, 200)]
    );

    if (selfManaged) {
      await conn.query('COMMIT');
    }

    // 审计日志（后续可扩展为写入积分流水表）
    console.debug(
      `[pointService] 发放积分: child=${childId}, +${points}, ` +
      `原因="${description}", 余额 ${currentPoints} -> ${newPoints}`
    );

    return newPoints;
  } catch (err) {
    if (selfManaged) {
      await conn.query('ROLLBACK');
    }
    throw err;
  } finally {
    if (selfManaged) {
      conn.release();
    }
  }
};

/**
 * 扣减儿童积分（原子操作）
 * 余额不足时抛出 ValidationError，不执行扣减
 *
 * @param {number} childId - 儿童用户 ID
 * @param {number} points - 扣减的积分数（必须为正整数）
 * @param {import('pg').PoolClient} [client=null] - 可选的外部事务客户端
 * @param {string} [description=''] - 流水描述
 * @param {string} [sourceType='other'] - 流水来源类型
 * @param {number|null} [redemptionId=null] - 兑换记录 ID（仅奖励兑换扣分，供拒绝/取消时精确退回）
 * @returns {Promise<number>} 扣减后的总积分
 * @throws {ValidationError} 积分数无效或余额不足
 * @throws {NotFoundError} 儿童用户不存在
 */
export const deductPoints = async (childId, points, client = null, description = '', sourceType = 'other', redemptionId = null) => {
  // 参数校验：积分必须为正整数
  if (!Number.isInteger(points) || points <= 0) {
    throw new ValidationError('扣减积分必须为正整数', 'INVALID_POINTS');
  }

  const selfManaged = !client;
  const conn = client || (await pool.connect());

  try {
    if (selfManaged) {
      await conn.query('BEGIN');
    }

    // 行锁锁定用户记录
    const result = await conn.query(
      'SELECT points FROM users WHERE id = $1 AND role = $2 FOR UPDATE',
      [childId, 'child']
    );

    if (result.rows.length === 0) {
      throw new NotFoundError('儿童用户不存在', 'CHILD_NOT_FOUND');
    }

    const currentPoints = result.rows[0].points;

    // 余额检查
    if (currentPoints < points) {
      throw new ValidationError(
        `积分不足，当前余额 ${currentPoints}，需要 ${points}`,
        'INSUFFICIENT_POINTS'
      );
    }

    const newPoints = currentPoints - points;

    await conn.query(
      'UPDATE users SET points = $1, updated_at = NOW() WHERE id = $2',
      [newPoints, childId]
    );

    // 写入积分流水（同一事务）；redemption_id 仅奖励兑换扣分时有值
    await conn.query(
      `INSERT INTO point_ledger (child_id, change_amount, balance_after, source_type, description, redemption_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [childId, -points, newPoints, sourceType, description.slice(0, 200), redemptionId]
    );

    if (selfManaged) {
      await conn.query('COMMIT');
    }

    console.debug(
      `[pointService] 扣减积分: child=${childId}, -${points}, ` +
      `余额 ${currentPoints} -> ${newPoints}`
    );

    return newPoints;
  } catch (err) {
    if (selfManaged) {
      await conn.query('ROLLBACK');
    }
    throw err;
  } finally {
    if (selfManaged) {
      conn.release();
    }
  }
};

export default { getPoints, awardPoints, deductPoints };

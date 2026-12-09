// 宠物状态服务
// 「米奇学习大闯关」宠物模块核心业务逻辑层
//
// 职责：
//   1. 宠物的获取与自动创建（getOrCreatePet）
//   2. 饱食度 / 心情值的时间衰减计算（applyHungerDecay / applyMoodDecay）
//   3. 获取宠物并持久化衰减结果（getPetWithDecay）
//   4. 经验-等级换算（calculateLevel）
//   5. 每日互动上限常量（getMaxInteractions）

import { pool } from '../config/database.js';

/**
 * 每日最大互动次数
 * 儿童每天最多与宠物互动 3 次
 */
const MAX_DAILY_INTERACTIONS = 3;

/**
 * 习惯打卡审核通过时给宠物增加的经验
 * 与积分一样在家长审核通过后发放，不在孩子提交时提前发放
 */
export const HABIT_CHECKIN_PET_EXP = 10;

/**
 * 饱食度衰减速率：每 2 小时衰减 1 点
 */
const HUNGER_DECAY_HOURS_PER_POINT = 2;

/**
 * 心情值衰减速率：每 4 小时衰减 1 点
 */
const MOOD_DECAY_HOURS_PER_POINT = 4;

/**
 * 根据经验值计算等级
 * 规则：每 100 经验升 1 级，level = floor(exp / 100) + 1
 *
 * @param {number} exp - 当前经验值
 * @returns {number} 计算出的等级（最小为 1）
 */
export const calculateLevel = (exp) => {
  const safeExp = Math.max(0, Math.floor(exp || 0));
  return Math.floor(safeExp / 100) + 1;
};

/**
 * 获取每日最大互动次数
 *
 * @returns {number} 每日最大互动次数（固定为 3）
 */
export const getMaxInteractions = () => MAX_DAILY_INTERACTIONS;

/**
 * 计算从 last_updated 到当前时间的小时差
 *
 * @param {Date|string} lastUpdated - 上次更新时间（Date 对象或时间戳字符串）
 * @returns {number} 小时差（向下取整，最小为 0）
 */
const hoursSince = (lastUpdated) => {
  const last = new Date(lastUpdated);
  const now = new Date();
  const diffMs = now - last;
  // 小于 0 说明时间异常（如时钟回拨），视为 0
  return Math.max(0, Math.floor(diffMs / (1000 * 60 * 60)));
};

/**
 * 计算饱食度衰减后的值
 * 规则：每 2 小时衰减 1 点，最低 0
 *
 * @param {Object} pet - 宠物对象（需包含 hunger 和 last_updated 字段）
 * @returns {number} 衰减后的饱食度（0-100）
 */
export const applyHungerDecay = (pet) => {
  const hours = hoursSince(pet.last_updated);
  const decay = Math.floor(hours / HUNGER_DECAY_HOURS_PER_POINT);
  return Math.max(0, (pet.hunger || 0) - decay);
};

/**
 * 计算心情值衰减后的值
 * 规则：每 4 小时衰减 1 点，最低 0
 *
 * @param {Object} pet - 宠物对象（需包含 mood 和 last_updated 字段）
 * @returns {number} 衰减后的心情值（0-100）
 */
export const applyMoodDecay = (pet) => {
  const hours = hoursSince(pet.last_updated);
  const decay = Math.floor(hours / MOOD_DECAY_HOURS_PER_POINT);
  return Math.max(0, (pet.mood || 0) - decay);
};

/**
 * 获取或创建宠物
 * 若该儿童尚无宠物记录，则创建一只默认宠物（name='小奇', level=1, exp=0, hunger=80, mood=80）
 *
 * @param {number} childId - 儿童用户 ID
 * @returns {Promise<Object>} 宠物对象
 */
export const getOrCreatePet = async (childId) => {
  // 先查询是否已有宠物
  const existing = await pool.query(
    'SELECT * FROM pets WHERE child_id = $1',
    [childId]
  );

  if (existing.rows.length > 0) {
    return existing.rows[0];
  }

  // 不存在则创建默认宠物
  const result = await pool.query(
    `INSERT INTO pets (child_id, name, level, exp, hunger, mood, today_interactions, last_interaction_date, last_updated)
     VALUES ($1, '小奇', 1, 0, 80, 80, 0, CURRENT_DATE, NOW())
     RETURNING *`,
    [childId]
  );

  console.debug(`[petService] 为儿童 ${childId} 创建默认宠物`);
  return result.rows[0];
};

/**
 * 获取宠物并应用时间衰减
 *
 * 流程：
 *   1. getOrCreatePet 获取（或创建）宠物
 *   2. 按时间计算饱食度 / 心情值衰减
 *   3. 如果发生衰减（值有变化），更新数据库中的 hunger、mood、last_updated
 *   4. 同步处理每日互动次数重置（跨天时 today_interactions 归零）
 *   5. 返回最新宠物对象
 *
 * @param {number} childId - 儿童用户 ID
 * @returns {Promise<Object>} 应用衰减后的宠物对象
 */
export const getPetWithDecay = async (childId) => {
  const pet = await getOrCreatePet(childId);

  // 计算衰减后的饱食度与心情值
  const decayedHunger = applyHungerDecay(pet);
  const decayedMood = applyMoodDecay(pet);

  // 判断是否跨天，需重置今日互动次数
  const today = new Date().toISOString().slice(0, 10);
  const lastDate = pet.last_interaction_date
    ? new Date(pet.last_interaction_date).toISOString().slice(0, 10)
    : null;

  const needDateReset = lastDate !== today;
  const hungerChanged = decayedHunger !== pet.hunger;
  const moodChanged = decayedMood !== pet.mood;

  // 有任意变化才更新数据库，减少无意义写入
  if (hungerChanged || moodChanged || needDateReset) {
    const result = await pool.query(
      `UPDATE pets
       SET hunger = $1,
           mood = $2,
           today_interactions = $3,
           last_updated = NOW(),
           updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [
        decayedHunger,
        decayedMood,
        needDateReset ? 0 : pet.today_interactions,
        pet.id,
      ]
    );

    return result.rows[0];
  }

  return pet;
};

/**
 * 更新宠物的经验值并自动计算等级
 * 经验增加后若等级提升，同步更新 level 字段
 *
 * @param {number} petId - 宠物 ID
 * @param {number} expGain - 经验增量（正整数）
 * @param {import('pg').PoolClient} [client=null] - 可选的外部事务客户端
 * @returns {Promise<Object>} 更新后的宠物对象
 */
export const addExp = async (petId, expGain, client = null) => {
  const conn = client || pool;

  // 读取当前经验
  const current = await conn.query(
    'SELECT exp FROM pets WHERE id = $1',
    [petId]
  );

  if (current.rows.length === 0) {
    throw new Error(`宠物 ${petId} 不存在`);
  }

  const newExp = (current.rows[0].exp || 0) + expGain;
  const newLevel = calculateLevel(newExp);

  const result = await conn.query(
    `UPDATE pets
     SET exp = $1, level = $2, updated_at = NOW()
     WHERE id = $3
     RETURNING *`,
    [newExp, newLevel, petId]
  );

  return result.rows[0];
};

/**
 * 按儿童 ID 增减宠物经验并自动重算等级
 *
 * 与 addExp 的区别：这里只拿到 childId（审核记录里只有孩子 ID），
 * 且宠物可能还没创建（孩子从未打开宠物页），因此先确保宠物存在。
 * 必须传入审核所在的事务 client，保证经验与积分、审核状态同生共死。
 *
 * @param {number} childId - 儿童用户 ID
 * @param {number} expGain - 经验增量，正数为增加、负数为扣回
 * @param {import('pg').PoolClient} [client=null] - 可选的外部事务客户端
 * @returns {Promise<{exp: number, level: number, gained: number}|null>}
 *          gained 为实际生效的增量（扣回时受 0 下限影响可能小于请求值）
 */
export const addExpByChildId = async (childId, expGain, client = null) => {
  const conn = client || pool;
  const requested = Math.trunc(Number(expGain) || 0);
  if (!requested) return null;

  // 宠物不存在时补建，避免老数据/从未打开宠物页的孩子丢失经验
  await conn.query(
    'INSERT INTO pets (child_id) VALUES ($1) ON CONFLICT (child_id) DO NOTHING',
    [childId]
  );

  const current = await conn.query(
    'SELECT id, exp FROM pets WHERE child_id = $1 FOR UPDATE',
    [childId]
  );
  if (current.rows.length === 0) return null;

  const pet = current.rows[0];
  const oldExp = Math.max(0, Math.floor(pet.exp || 0));
  const newExp = Math.max(0, oldExp + requested);
  const newLevel = calculateLevel(newExp);

  const result = await conn.query(
    `UPDATE pets
     SET exp = $1, level = $2, updated_at = NOW()
     WHERE id = $3
     RETURNING exp, level`,
    [newExp, newLevel, pet.id]
  );

  const row = result.rows[0] || {};
  return {
    exp: row.exp ?? newExp,
    level: row.level ?? newLevel,
    gained: newExp - oldExp,
  };
};

export default {
  calculateLevel,
  getMaxInteractions,
  applyHungerDecay,
  applyMoodDecay,
  getOrCreatePet,
  getPetWithDecay,
  addExp,
  addExpByChildId,
  HABIT_CHECKIN_PET_EXP,
};

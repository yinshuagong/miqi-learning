// 宠物控制器
// 处理宠物状态查询、喂食、互动、商城购买、装扮装备等请求
// 积分相关操作统一委托给 pointService，后端权威

import { pool } from '../config/database.js';
import { deductPoints, getPoints } from '../services/pointService.js';
import { unlockBadges } from '../services/badgeService.js';
import {
  getPetWithDecay,
  getMaxInteractions,
  addExp,
} from '../services/petService.js';
import {
  NotFoundError,
  ForbiddenError,
  ValidationError,
} from '../middleware/errorHandler.js';

/**
 * 工具函数：将日期对象转为 YYYY-MM-DD 格式字符串（本地日期）
 * 注意：不能用 toISOString()（那是 UTC，东八区 08:00 前会得到昨天）
 *
 * @returns {string} 今天的日期字符串
 */
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * 工具函数：将 pg 返回的 DATE（本地 00:00 的 Date 对象）转本地日期字符串
 * 不能用 toISOString()（UTC 转换会让日期倒退一天）
 */
const fmtLocalDate = (d) => {
  const dt = new Date(d);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
};

/**
 * 获取儿童已购买的装扮列表及当前已装备的装扮
 *
 * @param {number} childId - 儿童用户 ID
 * @param {import('pg').PoolClient} [client=null] - 可选的外部事务客户端
 * @returns {Promise<{ items: Array, equipped: Object|null, equipped_list: Array }>}
 */
const getOwnedItemsAndEquipped = async (childId, client = null) => {
  const conn = client || pool;

  // 查询所有已购买的商品（关联 pet_items 获取商品详情）
  const itemsResult = await conn.query(
    `SELECT pp.id AS purchase_id, pp.is_equipped, pp.purchased_at,
            pi.id AS item_id, pi.name, pi.type, pi.slot, pi.price, pi.description,
            pi.min_level, pi.effect, pi.icon_color
     FROM pet_purchases pp
     JOIN pet_items pi ON pp.item_id = pi.id
     WHERE pp.child_id = $1
     ORDER BY pp.purchased_at DESC`,
    [childId]
  );

  const items = itemsResult.rows;

  // 当前已装备的装扮（可多个部位共存，如帽+领结+披风）
  const equipped_list = items.filter((it) => it.is_equipped);
  // 兼容旧前端：优先返回 skin，其次第一个 accessory
  const equipped = equipped_list.find((it) => it.type === 'skin') || equipped_list[0] || null;

  return { items, equipped, equipped_list };
};

/**
 * GET /api/pet — 获取宠物状态
 *
 * 返回宠物当前状态（应用时间衰减后的值）+ 已拥有的装扮列表 + 已装备的装扮
 *
 * 响应: { success: true, data: { pet: {...}, items: [...], equipped: {...} } }
 */
export const getPet = async (req, res, next) => {
  try {
    const childId = req.user.id;

    // 获取宠物（应用衰减）
    const pet = await getPetWithDecay(childId);

    // 获取已购买的装扮及已装备项
    const { items, equipped, equipped_list } = await getOwnedItemsAndEquipped(childId);

    return res.json({
      success: true,
      data: {
        pet,
        items,
        equipped,
        equipped_list,
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/pet/feed — 喂食宠物
 *
 * 购买食物并立即使用，提升宠物饱食度
 * body: { item_id } — 食物商品 ID
 *
 * 逻辑：
 *   1. 获取宠物（应用衰减）
 *   2. 查 pet_items 确认是 food 类型且 is_active
 *   3. 检查宠物等级 >= min_level
 *   4. 扣积分（价格从 pet_items.price 读取）
 *   5. 饱食度 += effect.hunger（上限 100）
 *   6. 全部事务
 *
 * 响应: { success: true, data: { pet: {...}, points_spent, remaining_points } }
 */
export const feedPet = async (req, res, next) => {
  const client = await pool.connect();

  try {
    const childId = req.user.id;
    const itemId = parseInt(req.body.item_id, 10);

    if (Number.isNaN(itemId) || itemId < 1) {
      throw new ValidationError('item_id 必须为正整数', 'INVALID_ITEM_ID');
    }

    await client.query('BEGIN');

    // 1. 获取宠物（行锁，防止并发修改）
    const petResult = await client.query(
      'SELECT * FROM pets WHERE child_id = $1 FOR UPDATE',
      [childId]
    );

    if (petResult.rows.length === 0) {
      throw new NotFoundError('宠物不存在，请先获取宠物状态', 'PET_NOT_FOUND');
    }

    const pet = petResult.rows[0];

    // 2. 查食物商品，确认是 food 类型且在售
    const itemResult = await client.query(
      `SELECT * FROM pet_items WHERE id = $1 AND is_active = true FOR UPDATE`,
      [itemId]
    );

    if (itemResult.rows.length === 0) {
      throw new NotFoundError('商品不存在或已下架', 'ITEM_NOT_FOUND');
    }

    const item = itemResult.rows[0];

    if (item.type !== 'food') {
      throw new ValidationError('该商品不是食物，无法喂食', 'ITEM_NOT_FOOD');
    }

    // 3. 检查宠物等级是否达标
    if (pet.level < item.min_level) {
      throw new ForbiddenError(
        `宠物等级不足，需要 ${item.min_level} 级，当前 ${pet.level} 级`,
        'LEVEL_TOO_LOW'
      );
    }

    // 4. 扣积分（复用当前事务）
    const remainingPoints = await deductPoints(
      childId, item.price, client,
      `喂食: ${item.name}`, 'food'
    );

    // 5. 提升饱食度（上限 100）
    const hungerGain = item.effect?.hunger || 0;
    const newHunger = Math.min(100, (pet.hunger || 0) + hungerGain);

    const updatedPet = await client.query(
      `UPDATE pets
       SET hunger = $1, last_updated = NOW(), updated_at = NOW()
       WHERE id = $2
       RETURNING *`,
      [newHunger, pet.id]
    );

    await client.query('COMMIT');

    console.debug(
      `[petController] 喂食: child=${childId}, item=${itemId}, ` +
      `饱食度 ${pet.hunger} -> ${newHunger}, 花费 ${item.price} 积分`
    );

    return res.json({
      success: true,
      data: {
        pet: updatedPet.rows[0],
        points_spent: item.price,
        remaining_points: remainingPoints,
      },
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
};

/**
 * POST /api/pet/interact — 与宠物互动
 *
 * 每日最多互动 3 次，每次互动提升心情值 +10（上限 100），获得经验 +5
 * 跨天自动重置今日互动次数
 *
 * 响应: { success: true, data: { pet: {...}, interactions_today, max_interactions: 3 } }
 */
export const interactPet = async (req, res, next) => {
  const client = await pool.connect();

  try {
    const childId = req.user.id;

    await client.query('BEGIN');

    // 1. 获取宠物（行锁）
    const petResult = await client.query(
      'SELECT * FROM pets WHERE child_id = $1 FOR UPDATE',
      [childId]
    );

    if (petResult.rows.length === 0) {
      throw new NotFoundError('宠物不存在，请先获取宠物状态', 'PET_NOT_FOUND');
    }

    const pet = petResult.rows[0];

    // 2. 跨天重置互动次数
    const todayStr = today();
    const lastDate = pet.last_interaction_date
      ? fmtLocalDate(pet.last_interaction_date)
      : null;

    let interactionsToday = pet.today_interactions || 0;
    if (lastDate !== todayStr) {
      // 跨天，重置
      interactionsToday = 0;
    }

    // 3. 检查今日互动次数是否已达上限
    const maxInteractions = getMaxInteractions();
    if (interactionsToday >= maxInteractions) {
      throw new ValidationError(
        `今日已达到最大互动次数（${maxInteractions} 次），明天再来吧`,
        'INTERACTION_LIMIT_REACHED'
      );
    }

    // 4. 心情值 +10（上限 100），经验 +5
    const newMood = Math.min(100, (pet.mood || 0) + 10);
    const newExp = (pet.exp || 0) + 5;
    const newLevel = Math.floor(newExp / 100) + 1;
    const newInteractions = interactionsToday + 1;

    const updatedPet = await client.query(
      `UPDATE pets
       SET mood = $1,
           exp = $2,
           level = $3,
           today_interactions = $4,
           last_interaction_date = CURRENT_DATE,
           last_updated = NOW(),
           updated_at = NOW()
       WHERE id = $5
       RETURNING *`,
      [newMood, newExp, newLevel, newInteractions, pet.id]
    );

    // 互动加经验，升级达标可解锁「宠物等级」类徽章
    const badges = await unlockBadges(client, childId, [{ type: 'pet_level' }]);

    await client.query('COMMIT');

    console.debug(
      `[petController] 互动: child=${childId}, 心情 ${pet.mood} -> ${newMood}, ` +
      `经验 +5, 今日互动 ${newInteractions}/${maxInteractions}`
    );

    return res.json({
      success: true,
      data: {
        pet: updatedPet.rows[0],
        interactions_today: newInteractions,
        max_interactions: maxInteractions,
        new_badges: badges.new_badges,
        badge_points_earned: badges.points_earned,
      },
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
};

/**
 * GET /api/pet/items — 获取商城商品列表
 *
 * 家长和儿童均可访问
 * 对于儿童用户，额外返回每个商品是否已购买
 *
 * 响应: { success: true, data: { items: [...] } }
 */
export const getItems = async (req, res, next) => {
  try {
    const { role, id: userId } = req.user;

    // 查询所有在售商品
    const itemsResult = await pool.query(
      `SELECT * FROM pet_items WHERE is_active = true ORDER BY type, price ASC`
    );

    let items = itemsResult.rows;

    // 儿童用户：额外查询已购买的商品 ID 集合，标记 is_owned / is_equipped
    if (role === 'child') {
      const ownedResult = await pool.query(
        'SELECT item_id, is_equipped FROM pet_purchases WHERE child_id = $1',
        [userId]
      );
      const ownedIds = new Set(ownedResult.rows.map((r) => r.item_id));
      const equippedIds = new Set(
        ownedResult.rows.filter((r) => r.is_equipped).map((r) => r.item_id)
      );

      items = items.map((it) => ({
        ...it,
        is_owned: ownedIds.has(it.id),
        is_equipped: equippedIds.has(it.id),
      }));
    }

    return res.json({
      success: true,
      data: {
        items,
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/pet/items/:id/purchase — 购买商品
 *
 * 购买装扮类商品（skin / accessory），食物请使用喂食接口
 * 已购买过的商品不可重复购买
 *
 * 逻辑：
 *   1. 查 pet_items 确认存在且 is_active
 *   2. 获取宠物，检查等级 >= min_level
 *   3. 检查是否已购买（pet_purchases 查重）
 *   4. 扣积分
 *   5. 插入 pet_purchases 记录
 *   6. 事务
 *
 * 响应: { success: true, data: { message, remaining_points, purchase: {...} } }
 */
export const purchaseItem = async (req, res, next) => {
  const client = await pool.connect();

  try {
    const childId = req.user.id;
    const itemId = parseInt(req.params.id, 10);

    if (Number.isNaN(itemId) || itemId < 1) {
      throw new ValidationError('商品 ID 必须为正整数', 'INVALID_ITEM_ID');
    }

    await client.query('BEGIN');

    // 1. 查商品是否存在且在售
    const itemResult = await client.query(
      'SELECT * FROM pet_items WHERE id = $1 AND is_active = true FOR UPDATE',
      [itemId]
    );

    if (itemResult.rows.length === 0) {
      throw new NotFoundError('商品不存在或已下架', 'ITEM_NOT_FOUND');
    }

    const item = itemResult.rows[0];

    // 2. 获取宠物，检查等级
    const petResult = await client.query(
      'SELECT * FROM pets WHERE child_id = $1',
      [childId]
    );

    if (petResult.rows.length === 0) {
      throw new NotFoundError('宠物不存在，请先获取宠物状态', 'PET_NOT_FOUND');
    }

    const pet = petResult.rows[0];

    if (pet.level < item.min_level) {
      throw new ForbiddenError(
        `宠物等级不足，需要 ${item.min_level} 级，当前 ${pet.level} 级`,
        'LEVEL_TOO_LOW'
      );
    }

    // 3. 检查是否已购买（查重）
    const existing = await client.query(
      'SELECT id FROM pet_purchases WHERE child_id = $1 AND item_id = $2',
      [childId, itemId]
    );

    if (existing.rows.length > 0) {
      throw new ValidationError('该商品已购买，无需重复购买', 'ITEM_ALREADY_OWNED');
    }

    // 4. 扣积分（复用当前事务）
    const remainingPoints = await deductPoints(
      childId, item.price, client,
      `购买装扮: ${item.name}`, 'shop'
    );

    // 5. 插入购买记录（skin/accessory 自动装备，food 不装备）
    //    自动装备：同一部位的其他装扮先取消装备（不同部位可共存），当前装扮设为已装备
    let isEquippedNow = false;
    if (item.type === 'skin' || item.type === 'accessory') {
      // 同一部位其他装扮取消装备
      await client.query(
        `UPDATE pet_purchases pp
         SET is_equipped = false, updated_at = NOW()
         FROM pet_items pi
         WHERE pp.child_id = $1
           AND pp.item_id = pi.id
           AND pi.slot = $2
           AND pp.is_equipped = true`,
        [childId, item.slot]
      );
      isEquippedNow = true;
    }

    const purchaseResult = await client.query(
      `INSERT INTO pet_purchases (child_id, item_id, is_equipped, purchased_at)
       VALUES ($1, $2, $3, NOW())
       RETURNING *`,
      [childId, itemId, isEquippedNow]
    );

    await client.query('COMMIT');

    console.debug(
      `[petController] 购买: child=${childId}, item=${itemId}(${item.name}), ` +
      `花费 ${item.price} 积分, 余额 ${remainingPoints}`
    );

    return res.status(201).json({
      success: true,
      data: {
        message: `购买成功：${item.name}`,
        remaining_points: remainingPoints,
        purchase: {
          ...purchaseResult.rows[0],
          item: {
            id: item.id,
            name: item.name,
            type: item.type,
            price: item.price,
            description: item.description,
            min_level: item.min_level,
            effect: item.effect,
            icon_color: item.icon_color,
          },
        },
      },
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
};

/**
 * POST /api/pet/items/:id/equip — 装备装扮
 *
 * 将已购买的装扮设为装备状态，同类型的其他装扮自动取消装备
 *
 * 逻辑：
 *   1. 查 pet_purchases 确认已购买
 *   2. 同类型的其他装扮取消装备（is_equipped = false）
 *   3. 当前装扮设为 is_equipped = true
 *   4. 事务
 *
 * 响应: { success: true, data: { message, equipped_item: {...} } }
 */
export const equipItem = async (req, res, next) => {
  const client = await pool.connect();

  try {
    const childId = req.user.id;
    const itemId = parseInt(req.params.id, 10);

    if (Number.isNaN(itemId) || itemId < 1) {
      throw new ValidationError('商品 ID 必须为正整数', 'INVALID_ITEM_ID');
    }

    await client.query('BEGIN');

    // 1. 查购买记录，确认已购买（关联 pet_items 获取类型/部位信息）
    const purchaseResult = await client.query(
      `SELECT pp.*, pi.type, pi.name, pi.slot
       FROM pet_purchases pp
       JOIN pet_items pi ON pp.item_id = pi.id
       WHERE pp.child_id = $1 AND pp.item_id = $2
       FOR UPDATE`,
      [childId, itemId]
    );

    if (purchaseResult.rows.length === 0) {
      throw new NotFoundError('未拥有该商品，无法装备', 'PURCHASE_NOT_FOUND');
    }

    const purchase = purchaseResult.rows[0];
    const itemType = purchase.type;
    const itemSlot = purchase.slot;

    // 装备类型限制：仅 skin 和 accessory 可装备，food 不可
    if (itemType === 'food') {
      throw new ValidationError('食物类商品无法装备', 'ITEM_NOT_EQUIPPABLE');
    }

    // 2. 同一部位的其他装扮取消装备（不同部位可共存：帽+领结+披风）
    await client.query(
      `UPDATE pet_purchases pp
       SET is_equipped = false, updated_at = NOW()
       FROM pet_items pi
       WHERE pp.child_id = $1
         AND pp.item_id = pi.id
         AND pi.slot = $2
         AND pp.is_equipped = true`,
      [childId, itemSlot]
    );

    // 3. 当前装扮设为已装备
    const equippedResult = await client.query(
      `UPDATE pet_purchases
       SET is_equipped = true, updated_at = NOW()
       WHERE child_id = $1 AND item_id = $2
       RETURNING *`,
      [childId, itemId]
    );

    await client.query('COMMIT');

    console.debug(
      `[petController] 装备: child=${childId}, item=${itemId}(${purchase.name}), ` +
      `类型=${itemType}`
    );

    return res.json({
      success: true,
      data: {
        message: `已装备：${purchase.name}`,
        equipped_item: equippedResult.rows[0],
      },
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
};

export default {
  getPet,
  feedPet,
  interactPet,
  getItems,
  purchaseItem,
  equipItem,
};

// 认证控制器
// 处理用户注册、登录、登出、获取当前用户、儿童账号管理及模式切换等业务逻辑

import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { query } from '../config/database.js';
import { AppError, ValidationError, AuthError, ForbiddenError, NotFoundError } from '../middleware/errorHandler.js';

// bcrypt 加密轮数
const BCRYPT_ROUNDS = 10;

/**
 * 生成 JWT 令牌
 * @param {Object} user - 用户信息（至少包含 id、username、role、nickname）
 * @returns {string} JWT 令牌
 */
const generateToken = (user) => {
  const payload = {
    id: user.id,
    username: user.username,
    role: user.role,
    nickname: user.nickname,
  };
  const secret = process.env.JWT_SECRET;
  const expiresIn = process.env.JWT_EXPIRES_IN || '7d';
  return jwt.sign(payload, secret, { expiresIn });
};

/**
 * 从用户记录中提取安全字段（去除 password_hash 等敏感信息）
 * @param {Object} user - 数据库返回的用户记录
 * @returns {Object} 安全的用户对象
 */
const sanitizeUser = (user) => {
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    role: user.role,
    nickname: user.nickname,
    avatar_color: user.avatar_color,
    grade_level: user.grade_level,
    points: user.points,
    bind_code: user.bind_code,
    is_active: user.is_active,
    created_at: user.created_at,
    updated_at: user.updated_at,
  };
};

// ============ 注册（家长/孩子） ============

/**
 * 生成6位绑定码（去除易混淆字符 I/O/0/1）
 * @returns {string} 6位大写字母数字
 */
export const generateBindCode = () =>
  Array.from({ length: 6 }, () =>
    'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]
  ).join('');

/**
 * POST /api/auth/register
 * 个人注册：家长/孩子均可
 *  - role='parent'（默认）：原逻辑，注册家长账号
 *  - role='child'：注册孩子账号 + 生成绑定码 + 创建宠物
 */
export const register = async (req, res, next) => {
  try {
    const { username, password, nickname, role = 'parent' } = req.body;
    const isChild = role === 'child';

    // 检查用户名是否已被占用
    const existsRes = await query('SELECT id FROM users WHERE username = $1', [username]);
    if (existsRes.rows.length > 0) {
      throw new ValidationError('该用户名已被注册，请更换后重试', 'USERNAME_EXISTS');
    }

    // 加密密码
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    let user;

    if (isChild) {
      // 孩子注册：生成绑定码，插入后创建宠物
      const bindCode = generateBindCode();
      const insertRes = await query(
        `INSERT INTO users (username, password_hash, role, nickname, bind_code)
         VALUES ($1, $2, 'child', $3, $4)
         RETURNING id, username, role, nickname, avatar_color, grade_level, points, is_active, bind_code, created_at, updated_at`,
        [username, passwordHash, nickname, bindCode]
      );
      user = insertRes.rows[0];

      // 为孩子创建宠物（pets.child_id 唯一）
      await query('INSERT INTO pets (child_id) VALUES ($1)', [user.id]);
    } else {
      // 家长注册：原逻辑
      const insertRes = await query(
        `INSERT INTO users (username, password_hash, role, nickname)
         VALUES ($1, $2, 'parent', $3)
         RETURNING id, username, role, nickname, avatar_color, grade_level, points, is_active, bind_code, created_at, updated_at`,
        [username, passwordHash, nickname]
      );
      user = insertRes.rows[0];
    }

    const token = generateToken(user);

    res.status(201).json({
      success: true,
      data: {
        token,
        user: sanitizeUser(user),
      },
    });
  } catch (err) {
    next(err);
  }
};

// ============ 登录 ============

/**
 * POST /api/auth/login
 * 登录：查询用户 → 比对密码 → 签发 JWT
 * 安全考虑：用户名错误与密码错误返回同一提示，避免账号枚举
 */
export const login = async (req, res, next) => {
  try {
    const { username, password } = req.body;

    // 查询用户（仅限活跃账号）
    const selectRes = await query(
      `SELECT id, username, password_hash, role, nickname, avatar_color, grade_level, points, is_active, created_at, updated_at
       FROM users
       WHERE username = $1 AND is_active = true`,
      [username]
    );

    // 用户不存在或被禁用 → 统一返回"用户名或密码错误"
    if (selectRes.rows.length === 0) {
      throw new AuthError('用户名或密码错误', 'INVALID_CREDENTIALS');
    }

    const user = selectRes.rows[0];

    // 比对密码
    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      throw new AuthError('用户名或密码错误', 'INVALID_CREDENTIALS');
    }

    // 签发 JWT
    const token = generateToken(user);

    res.json({
      success: true,
      data: {
        token,
        user: sanitizeUser(user),
      },
    });
  } catch (err) {
    next(err);
  }
};

// ============ 登出 ============

/**
 * POST /api/auth/logout
 * 登出：JWT 无状态，服务端无需额外处理，客户端清除 token 即可
 */
export const logout = async (req, res, next) => {
  try {
    res.json({
      success: true,
      data: {
        message: '已退出登录',
      },
    });
  } catch (err) {
    next(err);
  }
};

// ============ 获取当前用户 ============

/**
 * GET /api/auth/me
 * 根据当前 JWT 中的用户 id 查询并返回完整用户信息（不含密码）
 */
export const me = async (req, res, next) => {
  try {
    const selectRes = await query(
      `SELECT id, username, role, nickname, avatar_color, grade_level, points, is_active, created_at, updated_at
       FROM users
       WHERE id = $1`,
      [req.user.id]
    );

    if (selectRes.rows.length === 0) {
      throw new NotFoundError('用户不存在');
    }

    const user = selectRes.rows[0];

    res.json({
      success: true,
      data: {
        user: sanitizeUser(user),
      },
    });
  } catch (err) {
    next(err);
  }
};

// ============ 儿童账号管理 ============

/**
 * POST /api/auth/children
 * 家长创建儿童账号：
 * 1. 校验用户名唯一性
 * 2. 加密密码后插入 users 表（role='child'）
 * 3. 写入 parent_children 关系表
 * 4. 为该儿童创建一只宠物（pets 表）
 * 5. 签发该儿童的 JWT
 */
export const createChild = async (req, res, next) => {
  try {
    const parentId = req.user.id;
    const { username, password, nickname, grade_level, avatar_color } = req.body;

    // 检查用户名是否已被占用
    const existsRes = await query('SELECT id FROM users WHERE username = $1', [username]);
    if (existsRes.rows.length > 0) {
      throw new ValidationError('该用户名已被注册，请更换后重试', 'USERNAME_EXISTS');
    }

    // 加密密码
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    // 生成绑定码（家长创建的孩子也自动生成，便于其他家长绑定）
    const bindCode = generateBindCode();

    // 插入儿童账号
    const insertRes = await query(
      `INSERT INTO users (username, password_hash, role, nickname, grade_level, avatar_color, bind_code)
       VALUES ($1, $2, 'child', $3, $4, $5, $6)
       RETURNING id, username, role, nickname, avatar_color, grade_level, points, bind_code, is_active, created_at, updated_at`,
      [username, passwordHash, nickname, grade_level, avatar_color || '#5DC7F5', bindCode]
    );

    const child = insertRes.rows[0];

    // 建立 parent-children 关系
    await query(
      `INSERT INTO parent_children (parent_id, child_id) VALUES ($1, $2)`,
      [parentId, child.id]
    );

    // 为儿童创建宠物（pets.child_id 唯一，默认值由数据库提供）
    await query(
      `INSERT INTO pets (child_id) VALUES ($1)`,
      [child.id]
    );

    // 签发该儿童的 JWT，便于家长直接切换至儿童模式
    const token = generateToken(child);

    res.status(201).json({
      success: true,
      data: {
        token,
        user: sanitizeUser(child),
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/auth/children
 * 获取当前家长的所有儿童账号列表
 */
export const listChildren = async (req, res, next) => {
  try {
    const parentId = req.user.id;

    const selectRes = await query(
      `SELECT u.id, u.username, u.role, u.nickname, u.avatar_color, u.grade_level, u.points, u.bind_code, u.is_active, u.created_at, u.updated_at
       FROM users u
       INNER JOIN parent_children pc ON pc.child_id = u.id
       WHERE pc.parent_id = $1
       ORDER BY (u.nickname LIKE '%米奇同学%') DESC, u.points DESC, u.created_at ASC`,
      [parentId]
    );

    res.json({
      success: true,
      data: {
        children: selectRes.rows.map(sanitizeUser),
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * PUT /api/auth/children/:id — 家长更新儿童账号（昵称/年级）
 */
export const updateChild = async (req, res, next) => {
  try {
    const parentId = req.user.id;
    const childId = parseInt(req.params.id, 10);
    if (Number.isNaN(childId)) {
      throw new ValidationError('儿童 ID 格式不正确', 'INVALID_ID');
    }

    const { nickname, grade_level } = req.body || {};

    // 校验归属关系
    const relRes = await query(
      'SELECT 1 FROM parent_children WHERE parent_id = $1 AND child_id = $2',
      [parentId, childId]
    );
    if (relRes.rows.length === 0) {
      throw new ForbiddenError('无权操作此儿童账号，或该儿童不存在', 'CHILD_NOT_OWNED');
    }

    // 校验年级范围（1-6）
    if (grade_level !== undefined && grade_level !== null) {
      const gl = parseInt(grade_level, 10);
      if (Number.isNaN(gl) || gl < 1 || gl > 6) {
        throw new ValidationError('年级必须是 1-6 的整数', 'INVALID_GRADE');
      }
    }

    const result = await query(
      `UPDATE users SET
         nickname = COALESCE($1, nickname),
         grade_level = COALESCE($2, grade_level),
         updated_at = NOW()
       WHERE id = $3 RETURNING id, username, nickname, grade_level, points`,
      [
        nickname !== undefined && nickname !== null ? String(nickname).trim() : null,
        grade_level !== undefined && grade_level !== null ? parseInt(grade_level, 10) : null,
        childId,
      ]
    );

    if (result.rows.length === 0) {
      throw new NotFoundError('儿童账号不存在', 'CHILD_NOT_FOUND');
    }

    res.json({ success: true, data: result.rows[0] });
  } catch (err) {
    next(err);
  }
};

/**
 * DELETE /api/auth/children/:id
 * 删除儿童账号：
 * 1. 校验该儿童确实属于当前家长
 * 2. 删除 users 记录（依赖 ON DELETE CASCADE 级联清理关系、宠物、记录等）
 */
export const deleteChild = async (req, res, next) => {
  try {
    const parentId = req.user.id;
    const childId = parseInt(req.params.id, 10);

    if (Number.isNaN(childId)) {
      throw new ValidationError('儿童 ID 格式不正确', 'INVALID_ID');
    }

    // 校验归属关系：该儿童必须属于当前家长
    const relRes = await query(
      `SELECT 1 FROM parent_children WHERE parent_id = $1 AND child_id = $2`,
      [parentId, childId]
    );

    if (relRes.rows.length === 0) {
      throw new ForbiddenError('无权操作此儿童账号，或该儿童不存在', 'CHILD_NOT_OWNED');
    }

    // 删除儿童账号（级联删除 parent_children、pets 等）
    await query('DELETE FROM users WHERE id = $1', [childId]);

    res.json({
      success: true,
      data: {
        message: '儿童账号已删除',
      },
    });
  } catch (err) {
    next(err);
  }
};

// ============ 绑定码机制 ============

/**
 * POST /api/auth/bind
 * 家长绑定已有孩子：孩子用户名 + 绑定码
 */
export const bindChild = async (req, res, next) => {
  try {
    const parentId = req.user.id;
    const { username, bind_code: bindCode } = req.body;

    if (!username || !bindCode) {
      throw new ValidationError('请填写孩子用户名和绑定码');
    }

    // 1. 按用户名查孩子（仅孩子角色、活跃账号）
    const childRes = await query(
      `SELECT id, username, role, nickname, avatar_color, grade_level, points, bind_code
       FROM users
       WHERE username = $1 AND role = 'child' AND is_active = true`,
      [String(username).trim()]
    );
    if (childRes.rows.length === 0) {
      throw new NotFoundError('未找到该孩子账号，请确认用户名是否正确', 'CHILD_NOT_FOUND');
    }

    const child = childRes.rows[0];

    // 2. 校验绑定码（大小写不敏感比较）
    if (!child.bind_code || child.bind_code.toUpperCase() !== String(bindCode).trim().toUpperCase()) {
      throw new ValidationError('绑定码不正确，请向孩子确认绑定码', 'INVALID_BIND_CODE');
    }

    // 3. 检查是否已绑定
    const relRes = await query(
      'SELECT 1 FROM parent_children WHERE parent_id = $1 AND child_id = $2',
      [parentId, child.id]
    );
    if (relRes.rows.length > 0) {
      throw new ValidationError('该孩子已在您的绑定列表中', 'ALREADY_BOUND');
    }

    // 4. 建立绑定关系
    await query(
      'INSERT INTO parent_children (parent_id, child_id) VALUES ($1, $2)',
      [parentId, child.id]
    );

    // 5. 若该孩子还没有宠物，补建（防老数据缺宠物）
    const petRes = await query('SELECT 1 FROM pets WHERE child_id = $1', [child.id]);
    if (petRes.rows.length === 0) {
      await query('INSERT INTO pets (child_id) VALUES ($1)', [child.id]);
    }

    res.status(201).json({
      success: true,
      data: { child: sanitizeUser(child) },
    });
  } catch (err) {
    next(err);
  }
};

// ============ 绑定码查看/重置 ============

/** 家长查看某孩子绑定码（需归属校验） */
export const getChildBindCode = async (req, res, next) => {
  try {
    const parentId = req.user.id;
    const childId = parseInt(req.params.id, 10);
    if (Number.isNaN(childId)) throw new ValidationError('儿童 ID 格式不正确', 'INVALID_ID');

    const relRes = await query(
      'SELECT 1 FROM parent_children WHERE parent_id = $1 AND child_id = $2',
      [parentId, childId]
    );
    if (relRes.rows.length === 0) {
      throw new ForbiddenError('无权查看此儿童账号', 'CHILD_NOT_OWNED');
    }

    const res2 = await query('SELECT bind_code FROM users WHERE id = $1', [childId]);
    if (res2.rows.length === 0) throw new NotFoundError('儿童账号不存在');

    res.json({ success: true, data: { bind_code: res2.rows[0].bind_code } });
  } catch (err) {
    next(err);
  }
};

/** 家长重置某孩子绑定码 */
export const resetChildBindCode = async (req, res, next) => {
  try {
    const parentId = req.user.id;
    const childId = parseInt(req.params.id, 10);
    if (Number.isNaN(childId)) throw new ValidationError('儿童 ID 格式不正确', 'INVALID_ID');

    const relRes = await query(
      'SELECT 1 FROM parent_children WHERE parent_id = $1 AND child_id = $2',
      [parentId, childId]
    );
    if (relRes.rows.length === 0) {
      throw new ForbiddenError('无权操作此儿童账号', 'CHILD_NOT_OWNED');
    }

    const newCode = generateBindCode();
    await query('UPDATE users SET bind_code = $1, updated_at = NOW() WHERE id = $2', [newCode, childId]);
    res.json({ success: true, data: { bind_code: newCode } });
  } catch (err) {
    next(err);
  }
};

/** 孩子查自己的绑定码 */
export const getMyBindCode = async (req, res, next) => {
  try {
    const res2 = await query('SELECT bind_code FROM users WHERE id = $1', [req.user.id]);
    if (res2.rows.length === 0) throw new NotFoundError('用户不存在');
    res.json({ success: true, data: { bind_code: res2.rows[0].bind_code } });
  } catch (err) {
    next(err);
  }
};

/** 孩子重置自己的绑定码 */
export const resetMyBindCode = async (req, res, next) => {
  try {
    const newCode = generateBindCode();
    await query('UPDATE users SET bind_code = $1, updated_at = NOW() WHERE id = $2', [newCode, req.user.id]);
    res.json({ success: true, data: { bind_code: newCode } });
  } catch (err) {
    next(err);
  }
};

// ============ 密码验证（儿童模式切回家长用） ============

/**
 * POST /api/auth/verify-password
 * 校验当前登录用户（Authorization 头中的 token 对应的用户）的密码
 * 前端在儿童模式下用备份的家长 token 调用，验证家长密码后才能切回家长模式
 */
export const verifyPassword = async (req, res, next) => {
  try {
    const { password } = req.body;

    if (!password || typeof password !== 'string' || !password.length) {
      throw new ValidationError('请输入密码', 'PASSWORD_REQUIRED');
    }

    // 查当前 token 用户的密码哈希
    const selectRes = await query(
      'SELECT id, password_hash, role FROM users WHERE id = $1',
      [req.user.id]
    );

    if (selectRes.rows.length === 0) {
      throw new NotFoundError('用户不存在');
    }

    const user = selectRes.rows[0];

    // 比对密码
    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      // 注意：不用 AuthError(401)——前端 api.js 对 401 会自动清会话跳登录页，
      // 会误伤孩子当前会话。用 400 业务校验失败即可。
      throw new ValidationError('密码错误，请重试', 'INVALID_PASSWORD');
    }

    res.json({
      success: true,
      data: {
        verified: true,
      },
    });
  } catch (err) {
    next(err);
  }
};

// ============ 模式切换 ============

/**
 * POST /api/auth/switch/:childId
 * 家长切换至儿童模式：
 * 1. 校验目标儿童属于当前家长
 * 2. 查询儿童信息
 * 3. 签发该儿童的 JWT
 */
export const switchToChild = async (req, res, next) => {
  try {
    const parentId = req.user.id;
    const childId = parseInt(req.params.childId, 10);

    if (Number.isNaN(childId)) {
      throw new ValidationError('儿童 ID 格式不正确', 'INVALID_ID');
    }

    // 校验归属关系并取出儿童信息
    const selectRes = await query(
      `SELECT u.id, u.username, u.role, u.nickname, u.avatar_color, u.grade_level, u.points, u.is_active, u.created_at, u.updated_at
       FROM users u
       INNER JOIN parent_children pc ON pc.child_id = u.id
       WHERE pc.parent_id = $1 AND u.id = $2 AND u.role = 'child' AND u.is_active = true`,
      [parentId, childId]
    );

    if (selectRes.rows.length === 0) {
      throw new NotFoundError('未找到该儿童账号，或该账号不属于当前家长');
    }

    const child = selectRes.rows[0];
    const token = generateToken(child);

    res.json({
      success: true,
      data: {
        token,
        user: sanitizeUser(child),
      },
    });
  } catch (err) {
    next(err);
  }
};

export default {
  register,
  login,
  logout,
  me,
  createChild,
  listChildren,
  updateChild,
  deleteChild,
  bindChild,
  getChildBindCode,
  resetChildBindCode,
  getMyBindCode,
  resetMyBindCode,
  verifyPassword,
  switchToChild,
};

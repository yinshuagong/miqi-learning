/**
 * 认证工具 auth.js
 * 米奇学习大闯关 - 用户认证与权限管理
 * Token 管理、用户信息存取、角色判断、登录态校验
 */

/**
 * Token 存储键名
 */
const TOKEN_KEY = 'miqi_token';
const USER_KEY = 'miqi_user';

/**
 * 获取当前 JWT token
 * @returns {string|null} token 字符串，未登录返回 null
 */
function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

/**
 * 保存 JWT token
 * @param {string} token - JWT token 字符串
 */
function setToken(token) {
  localStorage.setItem(TOKEN_KEY, token);
}

/**
 * 清除 JWT token
 */
function removeToken() {
  localStorage.removeItem(TOKEN_KEY);
}

/**
 * 获取当前登录用户信息
 * @returns {Object|null} 用户信息对象，未登录返回 null
 */
function getUser() {
  const userStr = localStorage.getItem(USER_KEY);
  if (!userStr) return null;
  try {
    return JSON.parse(userStr);
  } catch (e) {
    console.error('解析用户信息失败:', e);
    localStorage.removeItem(USER_KEY);
    return null;
  }
}

/**
 * 保存用户信息
 * @param {Object} user - 用户信息对象 { id, username, nickname, role, points }
 */
function setUser(user) {
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

/**
 * 清除本地缓存的用户信息（保留 token）
 * 与 removeToken() 区分：本函数只清用户信息，不改变登录态
 */
function removeUser() {
  localStorage.removeItem(USER_KEY);
}

/**
 * 判断是否已登录
 * @returns {boolean} 已登录返回 true
 */
function isLoggedIn() {
  return !!getToken();
}

/**
 * 判断当前用户是否为家长角色
 * @returns {boolean} 是家长返回 true
 */
function isParent() {
  const user = getUser();
  return user && user.role === 'parent';
}

/**
 * 判断当前用户是否为儿童角色
 * @returns {boolean} 是儿童返回 true
 */
function isChild() {
  const user = getUser();
  return user && user.role === 'child';
}

/**
 * 退出登录
 * 清除 token 和用户信息，跳转到登录页
 */
function logout() {
  removeToken();
  localStorage.removeItem(USER_KEY);
  // 跳转到登录页
  // 根据当前页面位置计算相对路径
  const path = window.location.pathname;
  if (path.includes('/pages/')) {
    window.location.href = '../index.html';
  } else {
    window.location.href = 'index.html';
  }
}

/**
 * 要求登录态校验
 * 未登录则跳转到登录页，应在每个需要认证的页面顶部调用
 * @param {Object} [options] - 配置项
 * @param {string} [options.redirect] - 自定义跳转地址
 * @returns {boolean} 已登录返回 true，未登录返回 false（并自动跳转）
 */
function requireAuth(options = {}) {
  if (!isLoggedIn()) {
    const redirect = options.redirect ||
      (window.location.pathname.includes('/pages/') ? '../index.html' : 'index.html');
    window.location.href = redirect;
    return false;
  }
  return true;
}

/**
 * 要求特定角色校验
 * @param {string} role - 要求的角色 'parent' | 'child'
 * @returns {boolean} 符合角色返回 true，否则跳转
 */
function requireRole(role) {
  if (!requireAuth()) return false;

  const user = getUser();
  if (!user || user.role !== role) {
    // 角色不匹配，跳转到对应首页
    if (role === 'parent') {
      window.location.href = 'parent-dashboard.html';
    } else {
      window.location.href = 'daily-practice.html';
    }
    return false;
  }
  return true;
}

/**
 * 更新用户信息中的部分字段
 * @param {Object} partial - 需要更新的字段
 */
function updateUser(partial) {
  const user = getUser();
  if (!user) return;
  const updated = { ...user, ...partial };
  setUser(updated);
}

// ============ 家长会话备份（用于"切换儿童模式"后返回） ============
const PARENT_TOKEN_KEY = 'miqi_parent_token';
const PARENT_USER_KEY = 'miqi_parent_user';

/**
 * 备份当前登录会话（切换儿童模式前调用，保存家长身份）
 * @param {string} token - 家长 JWT
 * @param {Object} user - 家长用户信息
 */
function saveParentSession(token, user) {
  if (token) localStorage.setItem(PARENT_TOKEN_KEY, token);
  if (user) localStorage.setItem(PARENT_USER_KEY, JSON.stringify(user));
}

/**
 * 是否存有家长会话备份（儿童模式下判断"可返回家长模式"）
 * @returns {boolean}
 */
function hasParentSession() {
  return !!localStorage.getItem(PARENT_TOKEN_KEY);
}

/**
 * 获取备份的家长 token（儿童模式下验证密码用）
 * @returns {string|null}
 */
function getParentToken() {
  return localStorage.getItem(PARENT_TOKEN_KEY);
}

/**
 * 恢复家长会话（从儿童模式返回）：切换 token/user 并清除备份
 *
 * 重要：备份不完整时必须返回 false 并清理备份，由调用方走「重新登录」。
 * 不能只清 USER_KEY 就返回 true —— 那会留下「家长 token + 儿童用户信息」的错配状态，
 * 导航会按儿童角色渲染，但请求以家长身份发出，是最难排查的一类 bug。
 * @returns {boolean} 是否恢复成功
 */
function restoreParentSession() {
  const token = localStorage.getItem(PARENT_TOKEN_KEY);
  if (!token) return false;

  const userStr = localStorage.getItem(PARENT_USER_KEY);
  let parentUser = null;
  if (userStr) {
    try {
      parentUser = JSON.parse(userStr);
    } catch (e) {
      console.error('[auth] 家长会话的用户信息已损坏，需重新登录', e);
      parentUser = null;
    }
  }

  if (!parentUser || typeof parentUser !== 'object') {
    // 备份不完整：清掉备份，让调用方走退出登录流程
    localStorage.removeItem(PARENT_TOKEN_KEY);
    localStorage.removeItem(PARENT_USER_KEY);
    return false;
  }

  setToken(token);
  setUser(parentUser);
  localStorage.removeItem(PARENT_TOKEN_KEY);
  localStorage.removeItem(PARENT_USER_KEY);
  return true;
}

// 暴露到全局
window.auth = {
  getToken,
  setToken,
  removeToken,
  getUser,
  setUser,
  removeUser,
  isLoggedIn,
  isParent,
  isChild,
  logout,
  requireAuth,
  requireRole,
  updateUser,
  saveParentSession,
  hasParentSession,
  getParentToken,
  restoreParentSession,
};

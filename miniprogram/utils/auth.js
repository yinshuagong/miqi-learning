// 认证与登录流程 auth.js
// 对齐 web 端：token/用户存 storage；支持家长会话备份（切换儿童模式）
const api = require('./request');

const KEY_TOKEN = 'miqi_token';
const KEY_USER = 'miqi_user';
const KEY_PARENT_TOKEN = 'miqi_parent_token';
const KEY_PARENT_USER = 'miqi_parent_user';

// ============ 会话存取 ============

function getToken() {
  return wx.getStorageSync(KEY_TOKEN) || '';
}

function getUser() {
  return wx.getStorageSync(KEY_USER) || null;
}

function saveSession(token, user) {
  wx.setStorageSync(KEY_TOKEN, token);
  wx.setStorageSync(KEY_USER, user);
}

function clearSession() {
  wx.removeStorageSync(KEY_TOKEN);
  wx.removeStorageSync(KEY_USER);
  bootPromise = null;
}

function isParent() {
  const u = getUser();
  return !!u && u.role === 'parent';
}

// ============ 家长会话备份（切换儿童模式用） ============

function saveParentSession() {
  wx.setStorageSync(KEY_PARENT_TOKEN, getToken());
  wx.setStorageSync(KEY_PARENT_USER, getUser());
}

function hasParentSession() {
  return !!wx.getStorageSync(KEY_PARENT_TOKEN);
}

function getParentToken() {
  return wx.getStorageSync(KEY_PARENT_TOKEN) || '';
}

function restoreParentSession() {
  const token = wx.getStorageSync(KEY_PARENT_TOKEN);
  const user = wx.getStorageSync(KEY_PARENT_USER);
  if (token) saveSession(token, user);
  wx.removeStorageSync(KEY_PARENT_TOKEN);
  wx.removeStorageSync(KEY_PARENT_USER);
  bootPromise = null;
  return user;
}

function clearParentSession() {
  wx.removeStorageSync(KEY_PARENT_TOKEN);
  wx.removeStorageSync(KEY_PARENT_USER);
}

// ============ 启动登录流程 ============

// wx.login 的 Promise 封装
function wxLoginCode() {
  return new Promise((resolve, reject) => {
    wx.login({
      success(res) {
        if (res.code) resolve(res.code);
        else reject(new Error('wx.login 失败'));
      },
      fail() {
        reject(new Error('wx.login 失败'));
      },
    });
  });
}

let bootPromise = null;

/**
 * 确保已登录，返回用户 Promise：
 * - 有 token → GET /auth/me 校验并刷新用户信息
 * - 无 token / 校验失败 → wx.login 静默登录：
 *   - openid 已绑定 → 直接登录
 *   - 未绑定 → 跳绑定页（票据放 globalData）
 */
function ensureLogin() {
  if (bootPromise) return bootPromise;
  bootPromise = (async () => {
    const token = getToken();
    if (token) {
      try {
        const res = await api.get('/auth/me');
        saveSession(token, res.user);
        return res.user;
      } catch (e) {
        // 401 已清会话；其他错误也继续走微信登录兜底
        if (e.status !== 401) clearSession();
      }
    }

    const code = await wxLoginCode();
    const res = await api.post('/auth/wx/login', { code });
    if (res.status === 'bound') {
      saveSession(res.token, res.user);
      return res.user;
    }

    // 未绑定 → 绑定页
    getApp().globalData.bindTicket = res.bind_ticket;
    wx.reLaunch({ url: '/pages/login/login' });
    return new Promise(() => {}); // 页面将被替换，挂起即可
  })();
  return bootPromise;
}

// 绑定成功后重置启动流程
function resetBoot() {
  bootPromise = null;
}

module.exports = {
  getToken,
  getUser,
  saveSession,
  clearSession,
  isParent,
  saveParentSession,
  hasParentSession,
  getParentToken,
  restoreParentSession,
  clearParentSession,
  ensureLogin,
  resetBoot,
};

// 请求封装 request.js
// 对齐 frontend/js/utils/api.js 的行为：Bearer 头、{success,data} 解包、401 处理
const { BASE_URL } = require('../config/env');

// 401 时的回调（由 auth.js 注册：清会话并重新走登录流程）
let unauthorizedHandler = null;

function setUnauthorizedHandler(fn) {
  unauthorizedHandler = fn;
}

function makeErr(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function buildQuery(params) {
  const parts = [];
  for (const key in params) {
    if (Object.prototype.hasOwnProperty.call(params, key)) {
      const v = params[key];
      if (v !== undefined && v !== null && v !== '') {
        parts.push(encodeURIComponent(key) + '=' + encodeURIComponent(v));
      }
    }
  }
  return parts.length ? '?' + parts.join('&') : '';
}

/**
 * 统一请求
 * @param {string} method GET/POST/PUT/DELETE
 * @param {string} path   接口路径（如 '/auth/login'，不含 /api 前缀）
 * @param {Object} opts   { data, params, headers }
 */
function request(method, path, opts = {}) {
  return new Promise((resolve, reject) => {
    const token = wx.getStorageSync('miqi_token') || '';
    const header = Object.assign(
      { 'Content-Type': 'application/json' },
      token ? { Authorization: 'Bearer ' + token } : {},
      opts.headers || {}
    );

    let url = BASE_URL + '/api' + (path.startsWith('/') ? path : '/' + path);
    if (opts.params) url += buildQuery(opts.params);

    wx.request({
      url,
      method,
      header,
      data: method === 'GET' ? undefined : opts.data || {},
      timeout: 15000,
      success(res) {
        // 401：会话失效，交给统一处理器（清会话→回首页重走登录）
        if (res.statusCode === 401) {
          if (unauthorizedHandler) unauthorizedHandler();
          return reject(makeErr(401, 'AUTH', '登录已过期，请重新进入'));
        }

        const body = res.data;
        if (res.statusCode >= 200 && res.statusCode < 300) {
          if (body && typeof body === 'object' && body.success === true && 'data' in body) {
            return resolve(body.data);
          }
          return resolve(body);
        }

        const msg =
          (body && body.error && body.error.message) ||
          (body && body.message) ||
          '请求失败(' + res.statusCode + ')';
        reject(makeErr(res.statusCode, (body && body.error && body.error.code) || '', msg));
      },
      fail() {
        reject(makeErr(0, 'NETWORK', '网络连接失败，请检查网络设置'));
      },
    });
  });
}

const api = {
  get(path, params, opts = {}) {
    return request('GET', path, { ...opts, params });
  },
  post(path, data, opts = {}) {
    return request('POST', path, { ...opts, data });
  },
  put(path, data, opts = {}) {
    return request('PUT', path, { ...opts, data });
  },
  del(path, params, opts = {}) {
    return request('DELETE', path, { ...opts, params });
  },
  /** 用指定 token 发请求（切换回家长模式验密码用） */
  withToken(token, method, path, opts = {}) {
    return request(method, path, { ...opts, headers: { Authorization: 'Bearer ' + token } });
  },
};

module.exports = api;
module.exports.setUnauthorizedHandler = setUnauthorizedHandler;

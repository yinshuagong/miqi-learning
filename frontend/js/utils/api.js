/**
 * API 请求封装 api.js
 * 米奇学习大闯关 - 统一 HTTP 请求工具
 * 自动携带 JWT、统一错误处理、401 自动跳转登录
 */

/* eslint-disable */

/**
 * API 基础地址
 * 默认 '/api'，可根据后端实际地址修改
 */
const API_BASE = '/api';

/**
 * 获取存储的 JWT token
 * @returns {string|null} token 字符串或 null
 */
function _getToken() {
  return localStorage.getItem('miqi_token');
}

/**
 * 构建完整 URL
 * @param {string} url - 接口路径（如 '/users/login'）
 * @returns {string} 完整 URL
 */
function _buildUrl(url) {
  // 如果已经是完整 URL，直接返回
  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url;
  }
  // 确保路径以 / 开头
  const path = url.startsWith('/') ? url : `/${url}`;
  return `${API_BASE}${path}`;
}

/**
 * 构建查询字符串
 * @param {Object} params - 参数对象
 * @returns {string} 查询字符串（不含 ?）
 */
function _buildQuery(params) {
  if (!params || typeof params !== 'object') return '';
  const searchParams = new URLSearchParams();
  for (const key in params) {
    if (Object.prototype.hasOwnProperty.call(params, key)) {
      const value = params[key];
      if (value !== undefined && value !== null) {
        searchParams.append(key, value);
      }
    }
  }
  const query = searchParams.toString();
  return query ? `?${query}` : '';
}

/**
 * 构建请求头
 * @param {Object} [extra] - 额外的头部信息
 * @param {boolean} [isFormData] - 是否为 FormData（不设置 Content-Type）
 * @returns {Object} 请求头对象
 */
function _buildHeaders(extra, isFormData) {
  const headers = {};

  if (!isFormData) {
    headers['Content-Type'] = 'application/json';
  }

  // 自动携带 JWT
  const token = _getToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  // 合并额外头部
  if (extra && typeof extra === 'object') {
    Object.assign(headers, extra);
  }

  return headers;
}

/**
 * 统一处理响应
 * @param {Response} response - fetch 响应对象
 * @returns {Promise<Object>} 解析后的 JSON 数据
 * @throws {Error} 非 2xx 状态码抛出错误
 */
async function _handleResponse(response) {
  // 401 未授权：清除 token 并跳转登录页
  if (response.status === 401) {
    localStorage.removeItem('miqi_token');
    localStorage.removeItem('miqi_user');
    // 避免在登录页重复跳转
    if (!window.location.pathname.includes('index.html') &&
        !window.location.pathname.endsWith('/')) {
      window.location.href = '../index.html';
    }
    throw new Error('登录已过期，请重新登录');
  }

  // 尝试解析 JSON
  let data;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await response.json();
  } else {
    data = await response.text();
  }

  // 非 2xx 状态码抛出错误
  if (!response.ok) {
    // 后端错误格式：{ success:false, error: { code, message, details } }
    // 优先取 error.message，其次顶层 message
    const msg = (data && data.error && data.error.message)
      ? data.error.message
      : ((data && data.message) ? data.message : `请求失败 (${response.status})`);
    const error = new Error(msg);
    error.status = response.status;
    error.data = data;
    throw error;
  }

  // 统一解包：后端返回 { success: true, data: {...} } 包装结构，
  // 直接返回 data，让调用方拿到的就是业务数据
  if (data && typeof data === 'object' && data.success === true && 'data' in data) {
    return data.data;
  }

  return data;
}

/**
 * 统一请求方法
 * @param {string} url - 接口路径
 * @param {Object} [options] - 请求配置
 * @returns {Promise<Object>} 响应数据
 */
async function _request(url, options = {}) {
  const {
    method = 'GET',
    data,
    params,
    headers,
    isFormData = false,
    signal,
  } = options;

  // 构建完整 URL（含查询参数）
  let fullUrl = _buildUrl(url);
  if (params) {
    fullUrl += _buildQuery(params);
  }

  // 构建请求配置
  const config = {
    method,
    headers: _buildHeaders(headers, isFormData),
    signal,
  };

  // 添加请求体
  if (data !== undefined && method !== 'GET' && method !== 'HEAD') {
    config.body = isFormData ? data : JSON.stringify(data);
  }

  try {
    const response = await fetch(fullUrl, config);
    return await _handleResponse(response);
  } catch (error) {
    // 网络错误处理
    if (error.name === 'AbortError') {
      throw new Error('请求已取消');
    }
    if (error.name === 'TypeError') {
      // fetch 网络错误（无法连接服务器）
      throw new Error('网络连接失败，请检查网络设置');
    }
    // 已经是处理过的错误，直接抛出
    throw error;
  }
}

/**
 * API 请求对象
 * 提供 get / post / put / del 四个方法
 */
const api = {
  /**
   * GET 请求
   * @param {string} url - 接口路径
   * @param {Object} [params] - 查询参数
   * @param {Object} [options] - 额外配置
   * @returns {Promise<Object>} 响应数据
   */
  get(url, params, options = {}) {
    return _request(url, { ...options, method: 'GET', params });
  },

  /**
   * POST 请求
   * @param {string} url - 接口路径
   * @param {Object} [data] - 请求体数据
   * @param {Object} [options] - 额外配置
   * @returns {Promise<Object>} 响应数据
   */
  post(url, data, options = {}) {
    return _request(url, { ...options, method: 'POST', data });
  },

  /**
   * PUT 请求
   * @param {string} url - 接口路径
   * @param {Object} [data] - 请求体数据
   * @param {Object} [options] - 额外配置
   * @returns {Promise<Object>} 响应数据
   */
  put(url, data, options = {}) {
    return _request(url, { ...options, method: 'PUT', data });
  },

  /**
   * DELETE 请求
   * @param {string} url - 接口路径
   * @param {Object} [params] - 查询参数
   * @param {Object} [options] - 额外配置
   * @returns {Promise<Object>} 响应数据
   */
  del(url, params, options = {}) {
    return _request(url, { ...options, method: 'DELETE', params });
  },

  // 兼容别名：部分页面写 api.delete(...)，实际方法名是 del
  delete(url, params, options = {}) {
    return _request(url, { ...options, method: 'DELETE', params });
  },

  /**
   * 文件上传（使用 FormData）
   * @param {string} url - 接口路径
   * @param {FormData} formData - FormData 对象
   * @param {Object} [options] - 额外配置
   * @returns {Promise<Object>} 响应数据
   */
  upload(url, formData, options = {}) {
    return _request(url, {
      ...options,
      method: 'POST',
      data: formData,
      isFormData: true,
    });
  },
};

// 暴露到全局
window.API_BASE = API_BASE;
window.api = api;

/**
 * 辅助函数工具库 helpers.js
 * 米奇学习大闯关 - 通用辅助函数集合
 * 提供日期、时间、防抖、节流、HTML 转义等工具函数
 */

/* eslint-disable */

/**
 * 格式化日期为 YYYY-MM-DD 格式
 * @param {Date|string|number} date - 日期对象、日期字符串或时间戳
 * @returns {string} YYYY-MM-DD 格式的日期字符串
 */
function formatDate(date) {
  const d = new Date(date);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * 格式化日期为中文格式：X月X日
 * @param {Date|string|number} date - 日期对象、日期字符串或时间戳
 * @returns {string} X月X日 格式的日期字符串
 */
function formatDateChinese(date) {
  const d = new Date(date);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

/**
 * 将秒数转换为 分:秒 格式
 * @param {number} seconds - 秒数
 * @returns {string} MM:SS 格式的时间字符串
 */
function formatTime(seconds) {
  // 确保是整数
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * 获取今天的日期字符串（YYYY-MM-DD）
 * @returns {string} 今天的日期
 */
function getToday() {
  return formatDate(new Date());
}

/**
 * 获取 N 天前的日期字符串
 * @param {number} days - 天数（正数表示过去，0 表示今天）
 * @returns {string} YYYY-MM-DD 格式的日期
 */
function getDateBefore(days) {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return formatDate(d);
}

/**
 * 防抖函数：延迟执行，在等待时间内再次调用则重新计时
 * @param {Function} fn - 需要防抖的函数
 * @param {number} delay - 延迟毫秒数
 * @returns {Function} 防抖后的函数
 */
function debounce(fn, delay) {
  let timer = null;
  return function (...args) {
    if (timer) {
      clearTimeout(timer);
    }
    timer = setTimeout(() => {
      fn.apply(this, args);
      timer = null;
    }, delay);
  };
}

/**
 * 节流函数：在指定时间间隔内最多执行一次
 * @param {Function} fn - 需要节流的函数
 * @param {number} delay - 间隔毫秒数
 * @returns {Function} 节流后的函数
 */
function throttle(fn, delay) {
  let lastTime = 0;
  let timer = null;
  return function (...args) {
    const now = Date.now();
    const remaining = delay - (now - lastTime);

    if (remaining <= 0) {
      // 超过间隔，立即执行
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      lastTime = now;
      fn.apply(this, args);
    } else if (!timer) {
      // 安排最后一次调用
      timer = setTimeout(() => {
        lastTime = Date.now();
        timer = null;
        fn.apply(this, args);
      }, remaining);
    }
  };
}

/**
 * HTML 转义：防止 XSS 攻击
 * @param {string} str - 需要转义的字符串
 * @returns {string} 转义后的安全字符串
 */
function escapeHtml(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * 计算百分比
 * @param {number} part - 部分值
 * @param {number} total - 总值
 * @param {number} [decimals=0] - 小数位数
 * @returns {number} 百分比值（0-100）
 */
function percentage(part, total, decimals = 0) {
  if (!total || total === 0) return 0;
  const result = (part / total) * 100;
  return Number(result.toFixed(decimals));
}

/**
 * 生成随机暖色调颜色
 * @returns {string} HSL 格式的暖色颜色字符串
 */
function randomColor() {
  // 暖色调范围：黄(50) -> 红(0) -> 粉(340)
  const hue = Math.random() > 0.5
    ? Math.floor(Math.random() * 50)            // 0-50: 红到黄
    : 340 + Math.floor(Math.random() * 20);     // 340-360: 粉到红
  const saturation = 70 + Math.floor(Math.random() * 20);  // 70-90%
  const lightness = 60 + Math.floor(Math.random() * 15);   // 60-75%
  return `hsl(${hue}, ${saturation}%, ${lightness}%)`;
}

/**
 * 生成唯一 ID（简单版本，基于时间戳和随机数）
 * @returns {string} 唯一标识符
 */
function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).substring(2, 9);
}

/**
 * 深拷贝对象
 * @param {*} obj - 需要拷贝的对象
 * @returns {*} 拷贝后的新对象
 */
function deepClone(obj) {
  if (obj === null || typeof obj !== 'object') return obj;
  if (obj instanceof Date) return new Date(obj.getTime());
  if (obj instanceof Array) return obj.map((item) => deepClone(item));
  if (obj instanceof Object) {
    const cloned = {};
    for (const key in obj) {
      if (Object.prototype.hasOwnProperty.call(obj, key)) {
        cloned[key] = deepClone(obj[key]);
      }
    }
    return cloned;
  }
}

/**
 * 获取 URL 查询参数
 * @param {string} [key] - 参数名，不传则返回所有参数对象
 * @returns {string|Object} 参数值或所有参数对象
 */
function getQueryParam(key) {
  const params = new URLSearchParams(window.location.search);
  if (key === undefined) {
    const result = {};
    params.forEach((value, k) => {
      result[k] = value;
    });
    return result;
  }
  return params.get(key);
}

/**
 * 存储相关键名常量
 * 方便统一管理和修改
 */
const STORAGE_KEYS = {
  TOKEN: 'miqi_token',           // JWT token
  USER: 'miqi_user',             // 用户信息
  THEME: 'miqi_theme',           // 主题
  LAST_PAGE: 'miqi_last_page',   // 上次访问页面
};

// 暴露到全局
window.helpers = {
  formatDate,
  formatDateChinese,
  formatTime,
  getToday,
  getDateBefore,
  debounce,
  throttle,
  escapeHtml,
  percentage,
  randomColor,
  generateId,
  deepClone,
  getQueryParam,
  STORAGE_KEYS,
};

// ES Module 导出（如需要可启用）
// export { formatDate, formatDateChinese, formatTime, getToday, getDateBefore, debounce, throttle, escapeHtml, percentage, randomColor, generateId, deepClone, getQueryParam, STORAGE_KEYS };

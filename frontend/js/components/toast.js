/**
 * Toast 组件增强 toast.js
 * 米奇学习大闯关 - 基于 ui.js 的 Toast 组件增强
 *
 * 说明：ui.js 中已实现基础 showToast，
 * 本文件提供更便捷的快捷方法和队列管理
 * 依赖：ui.js（showToast）
 */

/* eslint-disable */

/**
 * Toast 快捷方法：成功提示
 * @param {string} message - 提示文字
 * @param {number} [duration=2500] - 显示时长
 */
function toastSuccess(message, duration = 2500) {
  if (window.ui) ui.showToast(message, 'success', duration);
}

/**
 * Toast 快捷方法：错误提示
 * @param {string} message - 提示文字
 * @param {number} [duration=3500] - 显示时长（错误提示稍长）
 */
function toastError(message, duration = 3500) {
  if (window.ui) ui.showToast(message, 'error', duration);
}

/**
 * Toast 快捷方法：信息提示
 * @param {string} message - 提示文字
 * @param {number} [duration=3000] - 显示时长
 */
function toastInfo(message, duration = 3000) {
  if (window.ui) ui.showToast(message, 'info', duration);
}

/**
 * Toast 快捷方法：带加载状态的提示
 * 显示提示并在异步操作完成后切换为成功或失败
 * @param {string} message - 加载提示文字
 * @param {Promise} promise - 异步操作 Promise
 * @param {Object} [opts] - 配置 { successText, errorText }
 * @returns {Promise} 原始 Promise 的结果
 */
async function toastLoading(message, promise, opts = {}) {
  const { successText = '操作成功', errorText = '操作失败' } = opts;

  // 显示加载提示
  if (window.ui) ui.showToast(message, 'info', 10000);

  try {
    const result = await promise;
    // 清除加载提示，显示成功
    _clearAllToasts();
    toastSuccess(successText);
    return result;
  } catch (error) {
    // 清除加载提示，显示错误
    _clearAllToasts();
    toastError(error && error.message ? error.message : errorText);
    throw error;
  }
}

/**
 * 清除所有当前显示的 Toast
 */
function _clearAllToasts() {
  const container = document.querySelector('.toast-container');
  if (container) {
    container.innerHTML = '';
  }
}

// 暴露到全局
window.toast = {
  success: toastSuccess,
  error: toastError,
  info: toastInfo,
  loading: toastLoading,
  clear: _clearAllToasts,
};

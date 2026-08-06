/**
 * UI 工具库 ui.js
 * 米奇学习大闯关 - 通用 UI 交互工具
 * Toast 提示、弹窗、加载遮罩、空状态、错误状态
 */

/* eslint-disable */

/* ============================================================
   1. Toast 提示
   ============================================================ */

/**
 * Toast 容器单例
 */
let _toastContainer = null;

/**
 * 获取或创建 Toast 容器
 * @returns {HTMLElement} Toast 容器 DOM 元素
 */
function _getToastContainer() {
  if (_toastContainer && document.body.contains(_toastContainer)) {
    return _toastContainer;
  }
  _toastContainer = document.createElement('div');
  _toastContainer.className = 'toast-container';
  document.body.appendChild(_toastContainer);
  return _toastContainer;
}

/**
 * 显示 Toast 提示
 * @param {string} message - 提示文字
 * @param {string} [type='info'] - 提示类型：'success' | 'error' | 'info'
 * @param {number} [duration=3000] - 显示时长（毫秒）
 */
function showToast(message, type = 'info', duration = 3000) {
  const container = _getToastContainer();
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;

  // 根据类型选择图标 SVG
  const icons = {
    success: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>',
    error: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>',
    info: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M11 9h2V7h-2v2zm1 13C6.48 22 2 17.52 2 12S6.48 2 12 2s10 4.48 10 10-4.48 10-10 10zm-1-4h2v-6h-2v6z"/></svg>',
  };

  toast.innerHTML = `
    ${icons[type] || icons.info}
    <span>${message}</span>
  `;

  container.appendChild(toast);

  // 自动消失
  setTimeout(() => {
    toast.classList.add('toast-out');
    setTimeout(() => {
      if (toast.parentNode) {
        toast.parentNode.removeChild(toast);
      }
    }, 300);
  }, duration);
}

/* ============================================================
   2. 弹窗 Modal
   ============================================================ */

/**
 * 当前弹窗元素引用
 */
let _currentModal = null;

/**
 * 显示弹窗
 * @param {Object} options - 弹窗配置
 * @param {string} options.title - 弹窗标题
 * @param {string} options.content - 弹窗内容（HTML 字符串）
 * @param {Function} [options.onConfirm] - 确认回调
 * @param {Function} [options.onCancel] - 取消回调
 * @param {string} [options.confirmText='确认'] - 确认按钮文字
 * @param {string} [options.cancelText='取消'] - 取消按钮文字
 * @param {boolean} [options.showCancel=true] - 是否显示取消按钮
 * @param {boolean} [options.closeOnOverlay=true] - 点击遮罩是否关闭
 */
function showModal(options = {}) {
  // 如果已有弹窗，先关闭
  closeModal();

  const {
    title = '提示',
    content = '',
    onConfirm,
    onCancel,
    confirmText = '确认',
    cancelText = '取消',
    showCancel = true,
    closeOnOverlay = true,
  } = options;

  // 创建遮罩
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';

  // 创建弹窗内容
  const modalHtml = `
    <div class="modal-content">
      <div class="modal-header">
        <h3 class="modal-title">${title}</h3>
        <button class="modal-close" data-action="close">&times;</button>
      </div>
      <div class="modal-body">${content}</div>
      <div class="modal-footer">
        ${showCancel ? `<button class="btn-secondary" data-action="cancel">${cancelText}</button>` : ''}
        <button class="btn-primary" data-action="confirm">${confirmText}</button>
      </div>
    </div>
  `;

  overlay.innerHTML = modalHtml;
  document.body.appendChild(overlay);
  _currentModal = overlay;

  // 阻止点击内容区关闭
  overlay.querySelector('.modal-content').addEventListener('click', (e) => {
    e.stopPropagation();
  });

  // 遮罩点击关闭
  if (closeOnOverlay) {
    overlay.addEventListener('click', () => {
      closeModal();
      if (onCancel) onCancel();
    });
  }

  // 关闭按钮
  overlay.querySelector('[data-action="close"]').addEventListener('click', () => {
    closeModal();
    if (onCancel) onCancel();
  });

  // 取消按钮
  const cancelBtn = overlay.querySelector('[data-action="cancel"]');
  if (cancelBtn) {
    cancelBtn.addEventListener('click', () => {
      closeModal();
      if (onCancel) onCancel();
    });
  }

  // 确认按钮
  overlay.querySelector('[data-action="confirm"]').addEventListener('click', () => {
    // 先执行回调再关闭：onConfirm 里可能需要读取弹窗内表单的值（如新增任务/奖励）
    if (onConfirm) onConfirm();
    closeModal();
  });

  // ESC 键关闭
  const escHandler = (e) => {
    if (e.key === 'Escape') {
      closeModal();
      if (onCancel) onCancel();
      document.removeEventListener('keydown', escHandler);
    }
  };
  document.addEventListener('keydown', escHandler);
}

/**
 * 关闭弹窗
 */
function closeModal() {
  if (_currentModal && _currentModal.parentNode) {
    _currentModal.parentNode.removeChild(_currentModal);
    _currentModal = null;
  }
}

/* ============================================================
   3. 加载遮罩 Loading
   ============================================================ */

/**
 * 当前加载遮罩元素
 */
let _loadingOverlay = null;

/**
 * 显示全屏加载遮罩
 * @param {string} [text='加载中...'] - 加载提示文字
 */
function showLoading(text = '加载中...') {
  // 如果已有遮罩，先移除
  if (_loadingOverlay) {
    hideLoading();
  }

  const overlay = document.createElement('div');
  overlay.className = 'loading-overlay';
  overlay.innerHTML = `
    <div class="loading-spinner"></div>
    <p class="loading-text">${text}</p>
  `;

  document.body.appendChild(overlay);
  _loadingOverlay = overlay;
}

/**
 * 隐藏加载遮罩
 */
function hideLoading() {
  if (_loadingOverlay && _loadingOverlay.parentNode) {
    _loadingOverlay.parentNode.removeChild(_loadingOverlay);
    _loadingOverlay = null;
  }
}

/* ============================================================
   4. 空状态与错误状态
   ============================================================ */

/**
 * 空状态 SVG 图标
 */
const _EMPTY_ICON = `
  <svg class="empty-state-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
    <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8z"/>
    <path d="M12 7v6" stroke-linecap="round"/>
    <circle cx="12" cy="16" r="1" fill="currentColor"/>
  </svg>
`;

/**
 * 错误状态 SVG 图标
 */
const _ERROR_ICON = `
  <svg class="error-state-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
    <circle cx="12" cy="12" r="10"/>
    <path d="M12 8v4" stroke-linecap="round"/>
    <circle cx="12" cy="16" r="1" fill="currentColor"/>
  </svg>
`;

/**
 * 在容器中显示空状态
 * @param {HTMLElement|string} container - DOM 元素或选择器
 * @param {string} [message='暂无数据'] - 提示文字
 */
function showEmpty(container, message = '暂无数据') {
  const el = typeof container === 'string' ? document.querySelector(container) : container;
  if (!el) return;

  el.innerHTML = `
    <div class="empty-state">
      ${_EMPTY_ICON}
      <p class="empty-state-text">${message}</p>
    </div>
  `;
}

/**
 * 在容器中显示错误状态
 * @param {HTMLElement|string} container - DOM 元素或选择器
 * @param {string} [message='加载失败'] - 错误提示文字
 * @param {Function} [onRetry] - 重试回调函数
 */
function showError(container, message = '加载失败', onRetry) {
  const el = typeof container === 'string' ? document.querySelector(container) : container;
  if (!el) return;

  el.innerHTML = `
    <div class="error-state">
      ${_ERROR_ICON}
      <p class="error-state-text">${message}</p>
      ${onRetry ? '<button class="btn-secondary mt-16">重新加载</button>' : ''}
    </div>
  `;

  if (onRetry) {
    const retryBtn = el.querySelector('button');
    if (retryBtn) {
      retryBtn.addEventListener('click', onRetry);
    }
  }
}

// 暴露到全局
window.ui = {
  showToast,
  showModal,
  closeModal,
  showLoading,
  hideLoading,
  showEmpty,
  showError,
};

/**
 * UI 工具库 ui.js
 * 米奇学习大闯关 - 通用 UI 交互工具
 * Toast 提示、弹窗、加载遮罩、空状态、错误状态
 */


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
  _toastContainer.setAttribute('role', 'status');
  _toastContainer.setAttribute('aria-live', 'polite');
  _toastContainer.setAttribute('aria-atomic', 'false');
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
  if (type === 'error') toast.setAttribute('role', 'alert');

  // 根据类型选择图标 SVG
  const icons = {
    success: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>',
    error: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg>',
    info: '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M11 9h2V7h-2v2zm1 13C6.48 22 2 17.52 2 12S6.48 2 12 2s10 4.48 10 10-4.48 10-10 10zm-1-4h2v-6h-2v6z"/></svg>',
  };

  toast.innerHTML = `
    ${icons[type] || icons.info}
    <span></span>
  `;
  toast.querySelector('span').textContent = message;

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
let _modalReturnFocus = null;
let _modalKeyHandler = null;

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
 * @param {boolean} [options.danger=false] - 确认按钮是否使用危险操作样式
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
    danger = false,
  } = options;

  // 创建遮罩
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';

  // 创建弹窗内容
  const modalHtml = `
    <div class="modal-content" role="dialog" aria-modal="true" aria-labelledby="modalTitle" aria-describedby="modalBody" tabindex="-1">
      <div class="modal-header">
        <h3 class="modal-title" id="modalTitle">${title}</h3>
        <button type="button" class="modal-close" data-action="close" aria-label="关闭弹窗">&times;</button>
      </div>
      <div class="modal-body" id="modalBody">${content}</div>
      <div class="modal-footer">
        ${showCancel ? `<button class="btn-secondary" data-action="cancel">${cancelText}</button>` : ''}
        <button class="${danger ? 'btn-danger' : 'btn-primary'}" data-action="confirm">${confirmText}</button>
      </div>
    </div>
  `;

  overlay.innerHTML = modalHtml;
  document.body.appendChild(overlay);
  _currentModal = overlay;
  _modalReturnFocus = document.activeElement;

  _modalKeyHandler = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeModal();
      if (onCancel) onCancel();
      return;
    }
    if (e.key !== 'Tab') return;

    const modal = overlay.querySelector('.modal-content');
    const focusable = [...modal.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
      .filter((el) => el.offsetParent !== null);
    if (!focusable.length) {
      e.preventDefault();
      modal.focus();
      return;
    }
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
  document.addEventListener('keydown', _modalKeyHandler);
  requestAnimationFrame(() => {
    const firstFocusable = overlay.querySelector('button, input, select, textarea, a[href]');
    (firstFocusable || overlay.querySelector('.modal-content')).focus();
  });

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
}

/**
 * 关闭弹窗
 */
function closeModal() {
  if (_modalKeyHandler) {
    document.removeEventListener('keydown', _modalKeyHandler);
    _modalKeyHandler = null;
  }
  if (_currentModal && _currentModal.parentNode) {
    _currentModal.parentNode.removeChild(_currentModal);
    _currentModal = null;
  }
  if (_modalReturnFocus && document.contains(_modalReturnFocus)) {
    _modalReturnFocus.focus();
  }
  _modalReturnFocus = null;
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
  overlay.setAttribute('role', 'status');
  overlay.setAttribute('aria-live', 'polite');
  overlay.innerHTML = `
    <div class="loading-spinner" aria-hidden="true"></div>
    <p class="loading-text"></p>
  `;
  overlay.querySelector('.loading-text').textContent = text;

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
 * 在容器中显示加载状态（骨架条 + 文案）
 *
 * 与 showEmpty / showError 同一套垂直节奏，避免每个页面自己拼一段
 * 「正在加载…」的中文——项目里出现过「用空状态组件显示正在加载题目」
 * 这种把加载态和空状态混用的写法，用户看不出是没数据还是还在请求。
 * @param {HTMLElement|string} container - DOM 元素或选择器
 * @param {string} [message='正在加载…'] - 提示文字
 */
function showLoadingState(container, message = '正在加载…') {
  const el = typeof container === 'string' ? document.querySelector(container) : container;
  if (!el) return;

  el.setAttribute('aria-busy', 'true');
  el.innerHTML = `<div class="ui-state ui-state-loading" role="status">
    <div class="ui-state-skeleton" aria-hidden="true"><span></span><span></span><span></span></div>
    <p class="ui-state-text"></p>
  </div>`;
  el.querySelector('.ui-state-text').textContent = message;
}

/**
 * 在容器中显示空状态
 * @param {HTMLElement|string} container - DOM 元素或选择器
 * @param {string} [message='暂无数据'] - 提示文字
 * @param {string} [actionLabel] - 可选操作按钮文案
 * @param {Function} [onAction] - 操作回调
 */
function showEmpty(container, message = '暂无数据', actionLabel, onAction) {
  const el = typeof container === 'string' ? document.querySelector(container) : container;
  if (!el) return;

  el.setAttribute('aria-busy', 'false');
  el.innerHTML = `<div class="empty-state">${_EMPTY_ICON}<p class="empty-state-text"></p></div>`;
  el.querySelector('.empty-state-text').textContent = message;
  if (actionLabel && onAction) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn-primary ui-empty-action';
    button.textContent = actionLabel;
    button.addEventListener('click', onAction);
    el.querySelector('.empty-state').appendChild(button);
  }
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

  el.setAttribute('aria-busy', 'false');
  el.innerHTML = `<div class="error-state">${_ERROR_ICON}<p class="error-state-text"></p>${onRetry ? '<button type="button" class="btn-secondary mt-16">重新加载</button>' : ''}</div>`;
  el.querySelector('.error-state-text').textContent = message;

  if (onRetry) {
    const retryBtn = el.querySelector('button');
    if (retryBtn) {
      retryBtn.addEventListener('click', onRetry);
    }
  }
}

/**
 * 金币胶囊弹跳（得分反馈的一环）
 *
 * 提交任务 / 打卡成功后调用。导航栏积分胶囊可能刚被 renderNav 重建，
 * 所以这里现取现用，不缓存元素引用。
 * 动画本身定义在 theme-quest.css（儿童端），家长端主题不定义即无动画。
 */
function bumpCoins() {
  const el = document.querySelector('.navbar-points');
  if (!el) return;
  el.classList.remove('coin-bump');
  void el.offsetWidth; // 强制重排，保证连续两次调用都能重新触发动画
  el.classList.add('coin-bump');
  setTimeout(() => el.classList.remove('coin-bump'), 500);
}

/* ============================================================
   页面 hero 右上角的小狐狸（任务 / 习惯 / 每日一练 / 错题本共用）
   ------------------------------------------------------------
   四个页面都要「拉一次宠物 → 渲染 → 得分时开心两下」，
   放这里一份，页面只调 loadHeroPet / cheer / celebrate。
   宠物信息按容器缓存（WeakMap），页面刷新数据时不必重新拉。
   ============================================================ */
const _heroPetBase = new WeakMap();

function _resolveEl(target) {
  return typeof target === 'string' ? document.querySelector(target) : target;
}

/**
 * 拉一次宠物信息并渲染到 hero 容器；失败静默（hero 少一只宠物不影响任何功能）
 * @param {HTMLElement|string} target - hero 里的 .hero-pet 容器
 * @returns {Promise<Object|null>} 宠物基础信息，失败为 null
 */
async function loadHeroPet(target) {
  const el = _resolveEl(target);
  if (!el || typeof window.mountPetSprite !== 'function' || !window.api) return null;
  try {
    const res = await api.get('/pet');
    const pet = res.pet || res.data || res || {};
    const equipped = Array.isArray(res.equipped_list) ? res.equipped_list : [];
    const base = {
      level: pet.level || 1,
      colorScheme: pet.color_scheme || pet.color || 'orange',
      accessories: equipped
        .map((e) => (e && e.effect && e.effect.accessory) || null)
        .filter(Boolean),
    };
    _heroPetBase.set(el, base);
    setHeroPetState(el, 'idle');
    return base;
  } catch (e) {
    return null;
  }
}

/**
 * 切换 hero 小狐狸的状态（idle / happy / jumping / sleeping）
 * mountPetSprite 会覆盖 innerHTML，所以等级角标要在渲染之后补
 */
function setHeroPetState(target, spriteState) {
  const el = _resolveEl(target);
  if (!el) return;
  const base = _heroPetBase.get(el);
  if (!base || typeof window.mountPetSprite !== 'function') return;
  window.mountPetSprite(el, spriteState, {
    size: 76,
    colorScheme: base.colorScheme,
    accessories: base.accessories,
  });
  const lv = document.createElement('span');
  lv.className = 'hero-pet-lv';
  lv.textContent = `Lv.${base.level}`;
  el.appendChild(lv);
}

/** 小狐狸开心两下（不加金币弹跳，用于「标记掌握」这类不涉及积分的动作） */
function cheer(target) {
  const el = _resolveEl(target);
  if (!el || !_heroPetBase.has(el)) return;
  setHeroPetState(el, 'happy');
  el.classList.add('is-happy');
  setTimeout(() => {
    el.classList.remove('is-happy');
    setHeroPetState(el, 'idle');
  }, 1300);
}

/** 得分反馈：金币胶囊弹跳 + 小狐狸开心两下 */
function celebrate(target) {
  bumpCoins();
  cheer(target);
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
  showLoadingState,
  bumpCoins,
  loadHeroPet,
  setHeroPetState,
  cheer,
  celebrate,
};

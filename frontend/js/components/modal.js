/**
 * 通用弹窗组件增强 modal.js
 * 米奇学习大闯关 - 基于 ui.js 的弹窗组件增强
 *
 * 说明：ui.js 中已实现基础 showModal/closeModal，
 * 本文件提供更丰富的弹窗快捷方法（确认框、输入框、自定义内容）
 * 依赖：ui.js（showModal / closeModal）
 */

/* eslint-disable */

/**
 * 转义 HTML
 * @param {string} str - 原始字符串
 * @returns {string} 转义后的字符串
 */
function _modalEsc(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 确认弹窗（快捷方法）
 * @param {string} message - 确认提示文字
 * @param {Function} onConfirm - 确认回调
 * @param {Object} [opts] - 额外配置 { title, cancelText, confirmText }
 */
function confirmDialog(message, onConfirm, opts = {}) {
  if (!window.ui) {
    // 无 ui.js 时的降级处理
    if (window.confirm(message)) onConfirm();
    return;
  }
  ui.showModal({
    title: opts.title || '请确认',
    content: `<p style="text-align:center; padding: 8px 0;">${_modalEsc(message)}</p>`,
    confirmText: opts.confirmText || '确认',
    cancelText: opts.cancelText || '取消',
    onConfirm,
  });
}

/**
 * 提示弹窗（只有确认按钮）
 * @param {string} message - 提示文字
 * @param {Object} [opts] - 额外配置 { title, confirmText }
 */
function alertDialog(message, opts = {}) {
  if (!window.ui) {
    window.alert(message);
    return;
  }
  ui.showModal({
    title: opts.title || '提示',
    content: `<p style="text-align:center; padding: 8px 0;">${_modalEsc(message)}</p>`,
    confirmText: opts.confirmText || '知道了',
    showCancel: false,
  });
}

/**
 * 输入弹窗
 * @param {Object} opts - 配置
 * @param {string} opts.title - 标题
 * @param {string} opts.placeholder - 输入框占位符
 * @param {string} [opts.value] - 默认值
 * @param {string} [opts.label] - 输入框标签
 * @param {Function} onConfirm - 确认回调，参数为输入值
 * @param {Function} [onValidate] - 验证函数，返回错误信息字符串或 null
 */
function promptDialog(opts = {}, onConfirm, onValidate) {
  const {
    title = '请输入',
    placeholder = '',
    value = '',
    label = '',
  } = opts;

  if (!window.ui) {
    // 降级到浏览器原生 prompt
    const result = window.prompt(title, value);
    if (result !== null && onConfirm) onConfirm(result);
    return;
  }

  const inputId = 'modal-prompt-input';

  ui.showModal({
    title,
    content: `
      <div class="input-group" style="margin: 0;">
        ${label ? `<label class="input-label">${_modalEsc(label)}</label>` : ''}
        <input
          type="text"
          class="input-field"
          id="${inputId}"
          placeholder="${_modalEsc(placeholder)}"
          value="${_modalEsc(value)}"
          autocomplete="off"
        />
        <span class="input-error" id="${inputId}-error"></span>
      </div>
    `,
    confirmText: '确认',
    cancelText: '取消',
    onConfirm: () => {
      const inputEl = document.getElementById(inputId);
      const val = inputEl ? inputEl.value.trim() : '';

      // 验证
      if (onValidate) {
        const errMsg = onValidate(val);
        if (errMsg) {
          // 验证失败：重新显示弹窗并标记错误
          // 注意：showModal 会先关闭再打开，这里需要重新打开
          const errorEl = document.getElementById(`${inputId}-error`);
          if (errorEl) {
            errorEl.textContent = errMsg;
          }
          // 重新打开弹窗
          promptDialog(opts, onConfirm, onValidate);
          // 设置错误信息（弹窗重新创建后元素 ID 相同）
          setTimeout(() => {
            const newErrorEl = document.getElementById(`${inputId}-error`);
            const newInputEl = document.getElementById(inputId);
            if (newErrorEl) newErrorEl.textContent = errMsg;
            if (newInputEl) {
              newInputEl.value = val;
              newInputEl.focus();
            }
          }, 50);
          return;
        }
      }

      if (onConfirm) onConfirm(val);
    },
  });

  // 自动聚焦输入框
  setTimeout(() => {
    const inputEl = document.getElementById(inputId);
    if (inputEl) {
      inputEl.focus();
      // 回车确认
      inputEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          const confirmBtn = document.querySelector('.modal-footer .btn-primary');
          if (confirmBtn) confirmBtn.click();
        }
      });
    }
  }, 100);
}

// 暴露到全局
window.modal = {
  confirmDialog,
  alertDialog,
  promptDialog,
  close: () => window.ui && ui.closeModal(),
};

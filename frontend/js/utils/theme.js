/**
 * 主题切换 theme.js
 * 米奇学习大闯关 - 按登录角色切换视觉主题
 *
 * 儿童端 → theme-quest（闯关冒险风）
 * 家长端 → theme-flat （现代扁平风）
 *
 * 必须在 <head> 中同步引入，先于页面渲染执行，避免主题闪烁（FOUC）。
 * 只在 <html> 上挂 class，不改动任何 DOM 结构与页面 JS 逻辑。
 */
(function () {
  'use strict';

  var USER_KEY = 'miqi_user';

  function readRole() {
    try {
      var raw = localStorage.getItem(USER_KEY);
      if (!raw) return null;
      var u = JSON.parse(raw);
      return u && u.role ? u.role : null;
    } catch (e) {
      return null;
    }
  }

  function apply() {
    var role = readRole();
    // 未登录或角色异常时按儿童端处理（index.html 不引入本脚本，不受影响）
    var theme = role === 'parent' ? 'flat' : 'quest';
    var root = document.documentElement;
    root.classList.remove('theme-quest', 'theme-flat');
    root.classList.add('theme-' + theme);
    root.setAttribute('data-theme', theme);
    return theme;
  }

  apply();

  // 家长/儿童模式切换会写 localStorage 后跳转；同页多标签页时也能同步
  window.addEventListener('storage', function (e) {
    if (!e.key || e.key === USER_KEY) apply();
  });

  window.MiqiTheme = {
    apply: apply,
    role: readRole,
    current: function () {
      return document.documentElement.getAttribute('data-theme') || 'quest';
    }
  };
})();

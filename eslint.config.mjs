// ESLint 扁平配置（ESLint 9+ / 10）
//
// 目的很具体：拦截「引用了不存在的标识符」这类问题。
// 2026-12 曾出现 pet.js 使用未声明的 sel、auth.js 调用不存在的 removeUser()，
// 两处都被 `/* eslint-disable */` 掩盖，导致家长端积分扣除功能静默失效数月。
//
// 本项目是原生 JS + <script> 顺序加载，没有模块系统：
// 所有顶层 function 声明与 window.X 赋值都会成为全局，
// 因此必须显式登记这些全局名，否则 no-undef 会大量误报。
//
// 刻意不引入 eslint 的 recommended 预设：那是给新项目用的，
// 套到历史代码上会淹没真正重要的问题。这里只开与「引用错误」直接相关的规则。

/** 浏览器内置全局（不引入 globals 包，避免多余依赖） */
const browserGlobals = {
  window: 'readonly', document: 'readonly', localStorage: 'readonly', sessionStorage: 'readonly',
  console: 'readonly', navigator: 'readonly', location: 'readonly', history: 'readonly',
  screen: 'readonly', performance: 'readonly', crypto: 'readonly',
  fetch: 'readonly', URL: 'readonly', URLSearchParams: 'readonly', FormData: 'readonly',
  Blob: 'readonly', File: 'readonly', FileReader: 'readonly', Image: 'readonly',
  Response: 'readonly', Request: 'readonly', Headers: 'readonly', AbortController: 'readonly',
  setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly', clearInterval: 'readonly',
  requestAnimationFrame: 'readonly', cancelAnimationFrame: 'readonly',
  queueMicrotask: 'readonly', structuredClone: 'readonly',
  alert: 'readonly', confirm: 'readonly', prompt: 'readonly',
  matchMedia: 'readonly', getComputedStyle: 'readonly',
  IntersectionObserver: 'readonly', ResizeObserver: 'readonly', MutationObserver: 'readonly',
  CustomEvent: 'readonly', Event: 'readonly', KeyboardEvent: 'readonly',
  HTMLElement: 'readonly', Node: 'readonly', NodeList: 'readonly', DOMParser: 'readonly',
  XMLHttpRequest: 'readonly', WebSocket: 'readonly', Intl: 'readonly', Audio: 'readonly',
  SpeechSynthesisUtterance: 'readonly', speechSynthesis: 'readonly',
  event: 'readonly',
  self: 'readonly', caches: 'readonly', clients: 'readonly', importScripts: 'readonly',
};

/**
 * 项目内跨文件共享的全局名。
 * 来源：各 js 文件顶层的 function 声明，以及 `window.X =` 形式的显式导出。
 * 新增公共函数后请同步登记，否则会被 no-undef 误报。
 */
const appGlobals = {
  // utils/api.js
  api: 'readonly', API_BASE: 'readonly',
  // utils/auth.js
  auth: 'readonly',
  // utils/helpers.js
  helpers: 'readonly',
  escapeHtml: 'readonly', formatDate: 'readonly', formatDateChinese: 'readonly',
  formatTime: 'readonly', getToday: 'readonly', getDateBefore: 'readonly',
  getQueryParam: 'readonly', generateId: 'readonly', deepClone: 'readonly',
  debounce: 'readonly', throttle: 'readonly', renderWeekRow: 'readonly',
  percentage: 'readonly', randomColor: 'readonly',
  // utils/ui.js
  // 注：components/modal.js 与 components/toast.js 已删除（从未被任何页面引入），
  // 因此 modal / toast / alertDialog / confirmDialog / promptDialog / toastXxx
  // 这些全局名一并移除，避免误导后来者以为还可以用。
  ui: 'readonly',
  showToast: 'readonly', showModal: 'readonly', closeModal: 'readonly',
  showLoading: 'readonly', hideLoading: 'readonly',
  showEmpty: 'readonly', showError: 'readonly', showLoadingState: 'readonly',
  // utils/theme.js
  MiqiTheme: 'readonly',
  // utils/roleCopy.js
  roleCopy: 'readonly',
  // utils/subjects.js
  subjectCatalog: 'readonly',
  // components/nav.js
  renderNav: 'readonly', NAV_ICONS: 'readonly',
  // components/pet-sprite.js
  renderPetSprite: 'readonly', mountPetSprite: 'readonly',
  PET_COLOR_SCHEMES: 'readonly', getRandomColorScheme: 'readonly',
  // components/sortable-list.js
  SortableList: 'readonly',
  // pages/question-manage.js（行内 onclick 调用的全局）
  QM: 'readonly',
  // pages/habits.js（行内 onclick 调用的全局）
  __editBadge: 'readonly', __delBadge: 'readonly',
  __pickBadgeIcon: 'readonly', __pickHabitIcon: 'readonly',
};

export default [
  {
    ignores: ['frontend/_demo/**', 'frontend/icons/**'],
  },
  {
    files: ['frontend/js/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: { ...browserGlobals, ...appGlobals },
    },
    rules: {
      // 唯一必须为 error 的规则：引用未定义标识符
      'no-undef': 'error',
      // 重复声明同名声明的函数会静默覆盖前一个，属真实风险。
      // builtinGlobals:false 是必须的：本项目把跨文件公共函数登记在 globals 里，
      // 而它们正是在各自文件内用 function 声明的，否则每一条都会被误报为「重复定义」。
      'no-redeclare': ['error', { builtinGlobals: false }],
      // 明显写错的语法/结构问题
      'no-dupe-keys': 'error',
      'no-dupe-args': 'error',
      'no-dupe-class-members': 'error',
      'no-func-assign': 'error',
      'no-import-assign': 'error',
      'no-obj-calls': 'error',
      'no-sparse-arrays': 'error',
      'no-unreachable': 'error',
      'use-isnan': 'error',
      'valid-typeof': 'error',
      // 以下规则噪音大且不属于本次治理范围，显式关掉避免误报
      'no-unused-vars': 'off',
      'no-empty': 'off',
      'no-inner-declarations': 'off',
      'no-useless-escape': 'off',
      'no-prototype-builtins': 'off',
      'no-control-regex': 'off',
      'no-case-declarations': 'off',
      'no-fallthrough': 'off',
      'no-cond-assign': 'off',
      'no-self-assign': 'off',
      'no-async-promise-executor': 'off',
      'no-misleading-character-class': 'off',
      'no-unsafe-optional-chaining': 'off',
      'no-unexpected-multiline': 'off',
      'no-global-assign': 'error',
    },
  },
  {
    // Service Worker 运行在 worker 环境，有自己的全局
    files: ['frontend/sw.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: { ...browserGlobals },
    },
    rules: { 'no-undef': 'error', 'no-unreachable': 'error', 'use-isnan': 'error' },
  },
];

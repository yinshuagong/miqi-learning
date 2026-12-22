/**
 * 导航栏组件 nav.js
 * 米奇学习大闯关 - 顶部导航栏
 * 根据用户角色（家长/儿童）生成不同导航项
 */


/**
 * 导航图标 SVG 库
 * 每个图标用内联 SVG 绘制，不依赖外部资源
 */
const NAV_ICONS = {
  // 每日一练 - 书本图标
  daily: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>',
  // 任务清单 - 勾选列表图标
  tasks: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>',
  // 好习惯 - 心形图标
  habits: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>',
  // 错题本 - 警告图标
  mistakes: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
  // 我的宠物 - 九尾狐图标（简化版）
  pet: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="9" r="4"/><path d="M8 17c0-2 2-3 4-3s4 1 4 3"/><path d="M5 14l-2 4M19 14l2 4M3 12l-1 2M21 12l1 2"/></svg>',
  // 学习总览 - 图表图标
  overview: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>',
  // 任务管理 - 设置图标
  manage: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
  // 统计 - 柱状图图标
  stats: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="20" x2="12" y2="10"/><line x1="18" y1="20" x2="18" y2="4"/><line x1="6" y1="20" x2="6" y2="16"/></svg>',
  // 退出 - 退出图标
  logout: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>',
  // 切换 - 切换图标
  switch: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>',
  // 星星 - 积分图标
  star: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg>',
  // 礼物 - 积分兑换奖励图标
  gift: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13"/><path d="M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5"/></svg>',
  // 小爱提醒 - 音箱图标
  reminders: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="3"/><circle cx="12" cy="14" r="4"/><circle cx="12" cy="7" r="1"/></svg>',
  more: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
};

/**
 * 儿童导航项配置
 */
const CHILD_NAV_ITEMS = [
  { id: 'daily', label: '每日一练', icon: NAV_ICONS.daily, page: 'daily-practice.html' },
  { id: 'tasks', label: '任务', icon: NAV_ICONS.tasks, page: 'tasks.html' },
  { id: 'habits', label: '习惯', icon: NAV_ICONS.habits, page: 'habits.html' },
  { id: 'mistakes', label: '错题本', icon: NAV_ICONS.mistakes, page: 'wrong-questions.html' },
  { id: 'pet', label: '宠物', icon: NAV_ICONS.pet, page: 'pet.html' },
];

const CHILD_MORE_ITEMS = [
  { id: 'points', label: '积分明细', icon: NAV_ICONS.star, page: 'points.html' },
  { id: 'pointsDeduct', label: '积分扣除', icon: '➖', page: 'points-deduct.html' },
];

/**
 * 家长导航项配置
 */
const PARENT_NAV_ITEMS = [
  { id: 'overview', label: '学习总览', icon: NAV_ICONS.overview, page: 'parent-dashboard.html' },
  { id: 'reviews', label: '审核', icon: NAV_ICONS.stats, page: 'review.html' },
  { id: 'rewards', label: '积分兑换', icon: NAV_ICONS.gift, page: 'pet.html' },
  { id: 'habits', label: '习惯管理', icon: NAV_ICONS.habits, page: 'habits.html' },
  { id: 'manage', label: '任务管理', icon: NAV_ICONS.manage, page: 'tasks.html' },
];

const PARENT_MORE_ITEMS = [
  { id: 'reminders', label: '小爱提醒', icon: NAV_ICONS.reminders, page: 'reminders.html' },
  { id: 'stats', label: '错题统计', icon: NAV_ICONS.stats, page: 'wrong-questions.html' },
  { id: 'questions', label: '题库管理', icon: NAV_ICONS.daily, page: 'question-manage.html' },
];

/**
 * 获取当前页面文件名
 * @returns {string} 当前页面文件名（如 'daily-practice.html'）
 */
function _getCurrentPage() {
  const path = window.location.pathname;
  return path.substring(path.lastIndexOf('/') + 1) || 'index.html';
}

/**
 * 转义 HTML 防止 XSS
 * @param {string} str - 原始字符串
 * @returns {string} 转义后的字符串
 */
function _esc(str) {
  if (str == null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 页面级副作用登记表
 *
 * renderNav 会被同一个页面重复调用（例如提交任务后同步右上角积分），
 * 而 30s 轮询与 document 级监听是挂在 window/document 上的，
 * 不清理就会逐次叠加：儿童端每提交一次任务就多一个轮询器，
 * 到 10 次时每个页面 30s 内会打 10 个未读数请求。
 */
const _navGlobals = { timer: null, listeners: [] };

function _releaseNavGlobals() {
  if (_navGlobals.timer) {
    clearInterval(_navGlobals.timer);
    _navGlobals.timer = null;
  }
  _navGlobals.listeners.forEach(([event, handler]) => {
    document.removeEventListener(event, handler);
  });
  _navGlobals.listeners = [];
  // 通知面板挂在 body 上，不随导航栏重建；重渲染时强制收起，
  // 否则 DOM 换了新的、面板却还开着，状态与视觉不一致
  const stalePanel = document.getElementById('notifPanel');
  if (stalePanel) stalePanel.style.display = 'none';
}

/**
 * 渲染导航栏
 * 根据当前登录用户的角色生成对应导航项
 * @param {Object} [options] - 配置选项
 * @param {string} [options.container='#navbar'] - 导航栏挂载容器选择器
 * @returns {HTMLElement|null} 导航栏 DOM 元素
 */
function renderNav(options = {}) {
  // 依赖 auth.js 获取用户信息
  const user = (window.auth && auth.getUser()) ? auth.getUser() : null;
  if (!user) return null;

  const { container = '#navbar' } = options;
  const mountEl = document.querySelector(container);
  if (!mountEl) return null;

  const isParent = user.role === 'parent';

  // 先清掉上一次渲染留下的轮询与监听，再重新登记
  _releaseNavGlobals();
  const onDoc = (event, handler) => {
    document.addEventListener(event, handler);
    _navGlobals.listeners.push([event, handler]);
  };

  const navItems = user.role === 'parent' ? PARENT_NAV_ITEMS : CHILD_NAV_ITEMS;
  const moreItems = user.role === 'parent' ? PARENT_MORE_ITEMS : CHILD_MORE_ITEMS;
  const currentPage = _getCurrentPage();
  const moreActive = moreItems.some((item) => item.page === currentPage);

  const navItemsHtml = navItems.map((item) => {
    const isActive = currentPage === item.page ? ' active' : '';
    return `
      <a href="${item.page}" class="nav-item${isActive}" data-nav="${item.id}"${isActive ? ' aria-current="page"' : ''}>
        <span class="nav-icon" aria-hidden="true">${item.icon}</span>
        <span>${item.label}</span>
      </a>
    `;
  }).join('');

  const moreItemsHtml = moreItems.map((item) => `
    <a href="${item.page}" class="nav-more-link${currentPage === item.page ? ' active' : ''}"${currentPage === item.page ? ' aria-current="page"' : ''}>
      <span class="nav-more-icon" aria-hidden="true">${item.icon}</span>
      <span>${item.label}</span>
    </a>
  `).join('');

  // 用户名显示
  const displayName = _esc(user.nickname || user.username || '用户');
  // 积分显示（仅儿童）
  const pointsHtml = user.role === 'child' && user.points != null
    ? `<span class="navbar-points">${NAV_ICONS.star} ${user.points}</span>`
    : '';
  // 模式切换按钮（仅家长可见，用于切换到儿童视角）
  const modeSwitchHtml = user.role === 'parent'
    ? `<button class="navbar-mode-switch" id="navModeSwitch" title="切换为儿童视角">
        ${NAV_ICONS.switch} 儿童模式
      </button>`
    // 儿童模式且存在家长会话备份：显示"返回家长模式"
    : (window.auth && auth.hasParentSession && auth.hasParentSession()
      ? `<button class="navbar-mode-switch" id="navBackParent" title="返回家长模式">
          ${NAV_ICONS.switch} 家长模式
        </button>`
      : '');

  // 组装导航栏 HTML
  const navHtml = `
    <div class="navbar-logo">
      <span>🦊</span>
      <span>米奇学习大闯关</span>
    </div>
    <nav class="navbar-nav" aria-label="主导航">
      ${navItemsHtml}
      <button type="button" class="nav-item nav-more${moreActive ? ' active' : ''}" id="navMore"
        aria-label="更多导航" aria-expanded="false" aria-controls="navMorePanel"${moreActive ? ' aria-current="page"' : ''}>
        <span class="nav-icon" aria-hidden="true">${NAV_ICONS.more}</span>
        <span>更多</span>
      </button>
    </nav>
    <div class="nav-more-backdrop" id="navMoreBackdrop" hidden></div>
    <nav class="nav-more-panel" id="navMorePanel" aria-label="更多导航" hidden>
      <div class="nav-more-heading">更多功能</div>
      ${moreItemsHtml}
    </nav>
    <div class="navbar-right">
      <span class="navbar-username">${displayName}</span>
      ${pointsHtml}
      ${modeSwitchHtml}
      <button class="navbar-notif" id="navNotif" title="${isParent ? '通知' : '消息'}" aria-label="${isParent ? '通知' : '消息'}" aria-expanded="false" aria-controls="notifPanel">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
        <span class="navbar-notif-badge" id="navNotifBadge" style="display:none;">0</span>
      </button>
      <button class="navbar-logout" id="navLogout" title="退出登录" aria-label="退出登录">
        ${NAV_ICONS.logout}
      </button>
    </div>
  `;

  mountEl.innerHTML = navHtml;
  mountEl.classList.add('navbar');

  const moreBtn = mountEl.querySelector('#navMore');
  const morePanel = mountEl.querySelector('#navMorePanel');
  const moreBackdrop = mountEl.querySelector('#navMoreBackdrop');
  // 「更多」面板与遮罩必须挂到 body，不能留在导航栏里：
  // 导航栏在部分主题下带 backdrop-filter / transform，会成为 fixed 子元素的包含块，
  // 面板会相对导航栏定位而飞出屏幕（表现为点「更多」没有任何内容弹出）。
  if (morePanel) document.body.appendChild(morePanel);
  if (moreBackdrop) document.body.appendChild(moreBackdrop);
  let moreOpen = false;

  function setMoreOpen(open, restoreFocus = false) {
    moreOpen = open;
    morePanel.hidden = !open;
    moreBackdrop.hidden = !open;
    moreBtn.setAttribute('aria-expanded', String(open));
    if (open) {
      requestAnimationFrame(() => morePanel.querySelector('a')?.focus());
    } else if (restoreFocus) {
      moreBtn.focus();
    }
  }

  moreBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    setMoreOpen(!moreOpen);
  });
  moreBackdrop.addEventListener('click', () => setMoreOpen(false, true));
  morePanel.addEventListener('click', (event) => {
    if (event.target.closest('a')) setMoreOpen(false);
  });
  onDoc('click', (event) => {
    if (moreOpen && !event.target.closest('#navMorePanel') && !event.target.closest('#navMore')) {
      setMoreOpen(false);
    }
  });
  onDoc('keydown', (event) => {
    if (event.key === 'Escape' && moreOpen) {
      event.preventDefault();
      setMoreOpen(false, true);
    }
  });

  // 儿童：渲染后拉取最新积分（兑换/审核后积分会变，右上角实时同步）
  if (user.role === 'child' && window.api) {
    window.api.get('/auth/me')
      .then((me) => {
        const fresh = me?.user || me?.data?.user || me;
        const newPoints = fresh?.points;
        if (newPoints != null && fresh?.id === user.id) {
          const pointsEl = mountEl.querySelector('.navbar-points');
          // 注意：NAV_ICONS.star 是 SVG 字符串，必须用 innerHTML 渲染（textContent 会显示原始标签）
          if (pointsEl) pointsEl.innerHTML = `${NAV_ICONS.star} ${newPoints}`;
          // 同步 localStorage，其他页面读取一致
          if (window.auth && auth.updateUser) {
            auth.updateUser({ points: newPoints });
          }
        }
      })
      .catch(() => { /* 静默：拉取失败用本地缓存值 */ });
  }

  // 绑定退出按钮事件
  const logoutBtn = mountEl.querySelector('#navLogout');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', () => {
      if (window.ui && ui.showModal) {
        ui.showModal({
          title: '退出登录',
          content: '<p style="text-align:center;">确定要退出登录吗？</p>',
          confirmText: '退出',
          onConfirm: () => {
            auth.logout();
          },
        });
      } else {
        auth.logout();
      }
    });
  }

  // ===== 通知铃铛（家长「通知」/ 儿童「消息」）：角标 + 下拉列表 + 30s 轮询 =====
  let notifOpen = false;
  let lastNotifCount = 0;
  const notifBtn = mountEl.querySelector('#navNotif');
  const notifBadge = mountEl.querySelector('#navNotifBadge');

  function updateNotifBadge(count) {
    if (!notifBadge) return;
    if (count > 0) {
      notifBadge.style.display = 'inline-flex';
      notifBadge.textContent = count > 99 ? '99+' : count;
    } else {
      notifBadge.style.display = 'none';
    }
    // 新通知到达且面板未打开：toast 提示
    if (count > lastNotifCount && !notifOpen && window.ui && ui.showToast) {
      ui.showToast(isParent ? `您有 ${count} 条新通知待处理` : `你有 ${count} 条新消息`, 'info');
    }
    lastNotifCount = count;
  }

  async function refreshNotifCount() {
    try {
      const res = await window.api.get('/notifications/unread-count');
      const data = res?.data || res || {};
      updateNotifBadge(data.count || 0);
    } catch (e) { /* 静默 */ }
  }

  async function loadNotifList() {
    if (!notifBtn) return;
    const panel = document.getElementById('notifPanel');
    if (!panel) return;
    try {
      const res = await window.api.get('/notifications', { limit: 10 });
      const data = res?.data || res || {};
      const notifs = data.notifications || [];
      const escFn = (window.helpers && window.helpers.escapeHtml) ? window.helpers.escapeHtml : (s) => String(s ?? '');
      const fmtFn = (window.helpers && window.helpers.formatTime) ? window.helpers.formatTime : (s) => (s ? String(s).slice(0, 16) : '');
      // 儿童的通知行 parent_id 恒为 NULL，后端 LEFT JOIN 出的 child_name 就是孩子自己，
      // 显示出来等于「米奇 · 12-08 20:30」里的名字重复一遍，儿童端不展示
      const items = notifs.length === 0
        ? `<div style="text-align:center;color:#999;padding:24px;">${isParent ? '暂无通知' : '暂时没有新消息'}</div>`
        : notifs.map((n) => {
            const who = isParent ? escFn(n.child_name || '') : '';
            return `
            <div style="padding:10px 12px;border-bottom:1px solid #f0f0f0;${n.is_read ? 'opacity:.6;' : 'background:#FFFDF5;'}">
              <div style="font-size:13px;line-height:1.5;">🔔 ${escFn(n.content)}</div>
              <div style="font-size:11px;color:#999;margin-top:3px;">${who ? `${who} · ` : ''}${fmtFn(n.created_at)}</div>
            </div>`;
          }).join('');
      panel.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center;padding:10px 12px;border-bottom:1px solid #eee;font-weight:600;font-size:13px;">
          <span>${isParent ? '🔔 通知' : '🔔 我的消息'}</span>
          <button id="notifReadAll" style="font-size:12px;color:#5DC7F5;background:none;border:none;cursor:pointer;">全部已读</button>
        </div>
        ${items}`;
      const readAll = panel.querySelector('#notifReadAll');
      if (readAll) {
        readAll.addEventListener('click', async () => {
          await window.api.post('/notifications/read-all', {});
          updateNotifBadge(0);
          loadNotifList();
        });
      }
      // 打开面板即标记已读（逐个）
      const unreadIds = notifs.filter((n) => !n.is_read).map((n) => n.id);
      if (unreadIds.length > 0) {
        await window.api.post('/notifications/read', { ids: unreadIds });
        updateNotifBadge(0);
      }
    } catch (e) {
      panel.innerHTML = '<div style="text-align:center;color:#c62828;padding:20px;">通知加载失败</div>';
    }
  }

  function toggleNotifPanel() {
    if (!notifBtn) return;
    let panel = document.getElementById('notifPanel');
    if (!panel) {
      panel = document.createElement('div');
      panel.id = 'notifPanel';
      panel.style.cssText = 'position:fixed;top:calc(64px + var(--safe-top,0px) + 6px);right:12px;width:320px;max-width:calc(100vw - 24px);max-height:70vh;overflow-y:auto;background:#fff;border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.18);z-index:10001;';
      document.body.appendChild(panel);
      panel.addEventListener('click', (e) => e.stopPropagation());
    }
    if (notifOpen) {
      panel.style.display = 'none';
      notifOpen = false;
      notifBtn.setAttribute('aria-expanded', 'false');
    } else {
      panel.style.display = 'block';
      notifOpen = true;
      notifBtn.setAttribute('aria-expanded', 'true');
      loadNotifList();
    }
  }

  if (notifBtn) {
    notifBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleNotifPanel();
    });
    // 初始加载 + 30s 轮询
    refreshNotifCount();
    _navGlobals.timer = setInterval(refreshNotifCount, 30000);
    onDoc('click', () => {
      if (notifOpen) {
        const panel = document.getElementById('notifPanel');
        if (panel) panel.style.display = 'none';
        notifOpen = false;
        notifBtn.setAttribute('aria-expanded', 'false');
      }
    });
  }

  // 绑定模式切换按钮事件（家长切换到儿童视角）
  const modeSwitchBtn = mountEl.querySelector('#navModeSwitch');
  if (modeSwitchBtn) {
    modeSwitchBtn.addEventListener('click', () => {
      if (window.ui && ui.showModal) {
        ui.showModal({
          title: '选择儿童',
          content: '<p style="text-align:center;">请到「家长总览」页面选择要切换的儿童账号</p>',
          confirmText: '知道了',
          showCancel: false,
        });
      }
    });
  }

  // 绑定返回家长模式按钮事件（儿童模式下恢复家长会话，需验证家长密码）
  const backParentBtn = mountEl.querySelector('#navBackParent');
  if (backParentBtn) {
    backParentBtn.addEventListener('click', () => {
      if (!window.auth || !auth.hasParentSession || !auth.hasParentSession()) {
        showToast('未找到家长会话，请重新登录', 'error');
        auth.logout();
        return;
      }

      // 弹窗输入家长密码
      if (window.ui && ui.showModal) {
        ui.showModal({
          title: '🔒 返回家长模式',
          content: `<div style="display:flex;flex-direction:column;gap:12px;">
            <p style="font-size:13px;color:#666;margin:0;">请输入家长模式密码验证身份</p>
            <input type="password" class="input-field" id="parentPwdInput" placeholder="家长模式密码" autocomplete="current-password" style="letter-spacing:2px;">
          </div>`,
          confirmText: '验证并返回',
          cancelText: '取消',
          onConfirm: async () => {
            const pwd = document.getElementById('parentPwdInput')?.value || '';
            if (!pwd) {
              ui.showToast('请输入家长模式密码', 'error');
              return;
            }
            try {
              const parentToken = auth.getParentToken();
              // 用备份的家长 token 调验证接口
              await window.api.post('/auth/verify-password', { password: pwd }, {
                headers: { Authorization: `Bearer ${parentToken}` },
              });
              if (auth.restoreParentSession()) {
                ui.showToast('已返回家长模式', 'success');
                setTimeout(() => {
                  window.location.href = 'parent-dashboard.html';
                }, 500);
              } else {
                ui.showToast('家长会话已失效，请重新登录', 'error');
                auth.logout();
              }
            } catch (e) {
              ui.showToast(e.message || '密码验证失败', 'error');
            }
          },
        });
        // 聚焦密码输入框
        setTimeout(() => {
          const input = document.getElementById('parentPwdInput');
          if (input) input.focus();
        }, 200);
      } else {
        // 兜底：无弹窗组件时直接恢复（老环境）
        if (auth.restoreParentSession()) {
          showToast('已返回家长模式', 'success');
          setTimeout(() => {
            window.location.href = 'parent-dashboard.html';
          }, 500);
        }
      }
    });
  }

  return mountEl;
}

// 暴露到全局
window.renderNav = renderNav;
window.NAV_ICONS = NAV_ICONS;

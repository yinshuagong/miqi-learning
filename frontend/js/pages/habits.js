/**
 * 好习惯养成页面逻辑 habits.js
 * 米奇学习大闯关
 *
 * 功能：
 * 1. 加载习惯列表 + 今日打卡状态
 * 2. 打卡操作（调 checkin 接口）
 * 3. 打卡成功动画（粒子特效）
 * 4. 周统计柱状图渲染（纯CSS柱状图）
 * 5. 徽章展示（已解锁/未解锁）
 */


(function () {
  'use strict';

  /* ============================================================
     状态变量
     ============================================================ */
  const state = {
    currentCategory: 'study',  // 当前分类：study | life | exercise
    habits: [],                // 习惯列表
    weekStats: [],             // 周打卡统计
    badges: [],                // 徽章列表
    checkinIngIds: new Set(),  // 正在打卡的习惯ID（防重复）
    cancellingIds: new Set(),  // 正在撤销的待审核记录（防重复）
    isParent: false,           // 当前用户是否为家长（家长显示管理操作）
    checkin: null,             // 每日签到状态
    checkingIn: false,         // 签到请求进行中
  };
  let sortableList = null;

  /* ============================================================
     分类配置
     ============================================================ */
  const CATEGORY_CONFIG = {
    study: {
      name: '学习',
      iconClass: 'icon-study',
      barClass: 'bar-study',
      icon: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#5DC7F5" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>',
    },
    life: {
      name: '生活',
      iconClass: 'icon-life',
      barClass: 'bar-life',
      icon: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#7DDBA8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>',
    },
    sport: {
      name: '运动',
      iconClass: 'icon-exercise',
      barClass: 'bar-exercise',
      icon: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#FF8A65" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="2"/><path d="M12 7v5l-3 8M12 12l3 8M8 10l4-3 4 3"/></svg>',
    },
  };

  const PRESET_ICONS = ['📚', '✏️', '📖', '🎹', '🏀', '🏃', '💧', '🦷', '🍎', '🛏️', '🌙', '🧹'];
  const BADGE_PRESET_ICONS = ['🏅', '🥇', '🎖️', '🌟', '⭐', '🎯', '🔥', '⚡', '🏆', '👑', '💎', '🚀'];

  /* ============================================================
     DOM 元素引用
     ============================================================ */
  const el = {
    categoryTabs: document.getElementById('categoryTabs'),
    habitsList: document.getElementById('habitsList'),
    statsChart: document.getElementById('statsChart'),
    statsPeriod: document.getElementById('statsPeriod'),
    badgesGrid: document.getElementById('badgesGrid'),
    badgesSection: document.getElementById('badgesSection'),
    habitOverview: document.getElementById('habitOverview'),
    habitPending: document.getElementById('habitPending'),
    habitDone: document.getElementById('habitDone'),
    habitNextHint: document.getElementById('habitNextHint'),
    checkinToggle: document.getElementById('checkinToggle'),
    checkinPanel: document.getElementById('dailyCheckinPanel'),
    checkinStreak: document.getElementById('checkinStreak'),
    checkinState: document.getElementById('checkinState'),
    checkinRewards: document.getElementById('checkinRewards'),
    checkinCalendar: document.getElementById('checkinCalendar'),
  };

  /* ============================================================
     工具函数
     ============================================================ */

  function esc(str) {
    if (window.helpers && helpers.escapeHtml) return helpers.escapeHtml(str);
    if (str == null) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /**
   * 获取星期几中文名（周一~周日）
   */
  function getWeekdayName(date) {
    const days = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    return days[new Date(date).getDay()];
  }

  function fmtRecordTime(value) {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  /* ============================================================
     加载习惯列表
     ============================================================ */

  /**
   * 加载习惯数据
   */
  async function loadHabits() {
    showHabitsSkeleton();

    try {
      // GET /api/habits?category=
      const res = await api.get('/habits', { category: state.currentCategory });

      let habits = [];
      if (Array.isArray(res)) {
        habits = res;
      } else if (res && Array.isArray(res.habits)) {
        habits = res.habits;
      } else if (res && Array.isArray(res.data)) {
        habits = res.data;
      }

      state.habits = habits;
      renderHabits();
      // 习惯已展示出来后再自动签到，避免「只点签到不看习惯」
      maybeAutoCheckin();
    } catch (error) {
      showHabitsError(error, loadHabits);
    }
  }

  /**
   * 显示骨架屏
   */
  function showHabitsSkeleton() {
    let html = '';
    for (let i = 0; i < 3; i++) {
      html += `
        <div class="habit-card">
          <div class="skeleton skeleton-circle" style="width:52px;height:52px;border-radius:8px;"></div>
          <div class="habit-content" style="flex:1;">
            <div class="skeleton skeleton-line" style="width:50%;"></div>
            <div class="skeleton skeleton-line" style="width:30%;height:12px;"></div>
          </div>
          <div class="skeleton" style="width:80px;height:44px;border-radius:12px;"></div>
        </div>
      `;
    }
    el.habitsList.innerHTML = html;
  }

  /**
   * 显示错误
   */
  function showHabitsError(error, onRetry) {
    const msg = (error && error.message) ? error.message : '加载失败';
    if (window.ui && ui.showError) {
      ui.showError(el.habitsList, msg, onRetry);
    } else {
      el.habitsList.innerHTML = `<p class="text-danger" style="text-align:center;">${esc(msg)}</p>`;
    }
  }

  /* ============================================================
     渲染习惯卡片
     ============================================================ */

  function renderHabits() {
    if (state.habits.length === 0) {
      const catName = CATEGORY_CONFIG[state.currentCategory]?.name || '';
      if (window.ui && ui.showEmpty) {
        ui.showEmpty(el.habitsList, `还没有${catName}类习惯，选一个分类看看吧。`,
          state.isParent ? '添加习惯' : '看看其他分类',
          state.isParent ? showAddHabitModal : () => {
            const next = state.currentCategory === 'study' ? 'life' : 'study';
            document.querySelector(`.category-tab[data-category="${next}"]`)?.click();
          });
      } else {
        el.habitsList.innerHTML = `<p class="text-light" style="text-align:center;padding:40px;">还没有${catName}类习惯</p>`;
      }
      return;
    }

    const config = CATEGORY_CONFIG[state.currentCategory] || CATEGORY_CONFIG.study;

    const html = state.habits.map((habit) => {
      const habitId = habit.id;
      const name = habit.name || habit.title || '未命名习惯';
      const streak = habit.streak || habit.current_streak || 0;
      const todayCount = habit.today_count || 0;
      const pendingCount = habit.pending_count || 0;
      const usedCount = todayCount + pendingCount;
      const dailyLimit = habit.daily_limit || 3;
      const habitPoints = habit.points || 10;
      const checkedToday = usedCount > 0;
      const isPending = pendingCount > 0;
      const isCompleted = todayCount >= dailyLimit;
      const iconSvg = habit.icon || config.icon;
      const pendingRecords = state.isParent || !Array.isArray(habit.pending_records) ? [] : habit.pending_records;
      const pendingHtml = pendingRecords.length > 0 ? `
        <div class="pending-records">
          ${pendingRecords.map((record) => `
            <div class="pending-record">
              <span>${esc(fmtRecordTime(record.created_at))} · 待审核</span>
              <button type="button" class="pending-cancel-btn" data-record-id="${Number(record.id)}" aria-label="撤销 ${esc(fmtRecordTime(record.created_at))} 的打卡">撤销</button>
            </div>`).join('')}
        </div>` : '';

      // 家长模式：管理操作（编辑/删除）+ 每个孩子一列的本周打卡格子
      if (state.isParent) {
        const children = Array.isArray(habit.children) ? habit.children : [];
        const childWeeksHtml = children.length > 0
          ? children.map((child) => {
            const metaParts = [child.checked_today ? '今日已打卡' : '今日未打卡'];
            if (child.streak > 0) metaParts.push(`连续 ${child.streak} 天`);
            return `
              <div class="habit-child-week">
                <div class="habit-child-head">
                  <span class="habit-child-name">${esc(child.nickname || '孩子')}</span>
                  <span class="habit-child-meta">${esc(metaParts.join(' · '))}</span>
                </div>
                ${helpers.renderWeekRow(child.week)}
              </div>`;
          }).join('')
          : '<p class="habit-child-empty">还没有绑定孩子</p>';

        return `
        <article class="habit-card" data-habit-id="${habitId}">
          <div class="habit-icon ${config.iconClass}" aria-hidden="true">${iconSvg}</div>
          <div class="habit-content">
            <h3 class="habit-name">${esc(name)}</h3>
            <p class="habit-points-info">每次 +${habitPoints} 积分 · 每日上限 ${dailyLimit} 次</p>
            ${habit.description ? `<p class="habit-desc">${esc(habit.description)}</p>` : ''}
            <div class="habit-children-weeks">${childWeeksHtml}</div>
          </div>
          <div class="habit-manage-actions">
            <button type="button" class="btn-mini-primary" data-action="edit" data-habit-id="${habitId}">编辑</button>
            <button type="button" class="btn-mini-danger" data-action="del" data-habit-id="${habitId}">删除</button>
          </div>
        </article>
      `;
      }

      // 打卡按钮状态（已通过 + 待审核达到上限时禁用）
      let btnClass = 'habit-checkin-btn ';
      let btnText = '';
      let btnIcon = '';
      if (usedCount >= dailyLimit) {
        btnClass += isPending ? 'btn-checked pending' : 'btn-checked';
        btnText = isPending ? `待审核 ${pendingCount} 次` : '已完成';
        btnIcon = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg>';
      } else if (checkedToday) {
        btnClass += 'btn-unchecked';
        btnText = `再打卡 +${habitPoints}`;
        btnIcon = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>';
      } else {
        btnClass += 'btn-unchecked';
        btnText = `打卡 +${habitPoints}`;
        btnIcon = '<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>';
      }

      // 连续天数展示（有streak才显示）
      const streakHtml = streak > 0
        ? `<span class="habit-streak">
             <svg class="fire-icon" width="14" height="14" viewBox="0 0 24 24" fill="#FF8A65"><path d="M13.5.67s.74 2.65.74 4.8c0 2.06-1.35 3.73-3.41 3.73-2.07 0-3.63-1.67-3.63-3.73l.03-.36C5.21 7.51 4 10.62 4 14c0 4.42 3.58 8 8 8s8-3.58 8-8C20 8.61 17.41 3.8 13.5.67zM11.71 19c-1.78 0-3.22-1.4-3.22-3.14 0-1.62 1.05-2.76 2.81-3.12 1.77-.36 3.6-1.21 4.62-2.58.39 1.29.59 2.65.59 4.04 0 2.65-2.15 4.8-4.8 4.8z"/></svg>
             连续 ${streak} 天
           </span>`
        : (checkedToday ? '<span class="habit-checked-text">今日已有打卡记录</span>' : '');

      const statusBadge = isCompleted
        ? '<span class="habit-status done">已完成</span>'
        : isPending ? '<span class="habit-status pending">⏳ 待审核</span>'
          : checkedToday ? `<span class="habit-status">进行中 ${usedCount}/${dailyLimit}</span>`
            : '<span class="habit-status">待打卡</span>';

      return `
        <article class="habit-card ${isCompleted ? 'is-complete' : ''} ${isPending ? 'is-pending' : ''} is-sortable" data-habit-id="${habitId}">
          <button type="button" class="sort-handle" aria-label="拖动调整${esc(name)}的顺序" title="按住拖动排序">
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><circle cx="8" cy="5" r="1.6"/><circle cx="16" cy="5" r="1.6"/><circle cx="8" cy="12" r="1.6"/><circle cx="16" cy="12" r="1.6"/><circle cx="8" cy="19" r="1.6"/><circle cx="16" cy="19" r="1.6"/></svg>
          </button>
          <div class="habit-icon ${config.iconClass}" aria-hidden="true">${iconSvg}</div>
          <div class="habit-content">
            <div class="habit-heading">
              <h3 class="habit-name">${esc(name)}</h3>
              ${statusBadge}
            </div>
            <p class="habit-limit-info">每日 ${dailyLimit} 次 · 每次 +${habitPoints} 积分</p>
            ${streakHtml}
            ${pendingHtml}
          </div>
          <button type="button" class="${btnClass}" data-habit-id="${habitId}" aria-label="${esc(name)}：${esc(btnText)}" ${usedCount >= dailyLimit ? 'disabled' : ''}>
            ${btnIcon}
            <span>${btnText}</span>
          </button>
          ${helpers.renderWeekRow(habit.week)}
        </article>
      `;
    }).join('');

    el.habitsList.innerHTML = html;
    updateTodayOverview();

    // 绑定打卡按钮事件
    bindCheckinEvents();
    // 绑定家长管理按钮事件
    bindManageEvents();
    if (!state.isParent && window.SortableList) {
      if (!sortableList) {
        sortableList = SortableList.init({
          container: el.habitsList,
          itemSelector: '.habit-card',
          handleSelector: '.sort-handle',
          onReorder: async (ids) => {
            try {
              await api.put('/habits/reorder', { ids: ids.map(Number) });
              const byId = new Map(state.habits.map((habit) => [String(habit.id), habit]));
              state.habits = ids.map((id) => byId.get(String(id))).filter(Boolean);
            } catch (error) {
              showToast(error.message || '保存顺序失败', 'error');
              throw error;
            }
          },
        });
      } else {
        sortableList.refresh();
      }
    }
  }

  function updateTodayOverview() {
    const pending = state.habits.filter((h) => (h.pending_count || 0) > 0 && (h.today_count || 0) < (h.daily_limit || 3)).length;
    const done = state.habits.filter((h) => (h.today_count || 0) >= (h.daily_limit || 3)).length;
    const todo = state.habits.filter((h) => (h.today_count || 0) + (h.pending_count || 0) < (h.daily_limit || 3)).length;
    el.habitPending.textContent = pending;
    el.habitDone.textContent = done;
    el.habitNextHint.textContent = todo > 0 ? `还有 ${todo} 个习惯可以打卡` : pending > 0 ? '打卡已提交，等家长审核吧' : '今天的打卡目标已完成';
    renderHero();
  }

  /* ============================================================
     今日打卡 hero（批次3，仅儿童端）
     统计口径与任务页一致：进度按「提交次数」算，提交一次就前进一格。
     ============================================================ */
  function heroEls() {
    const root = document.getElementById('habitHero');
    if (!root) return null;
    return {
      root,
      ratio: document.getElementById('habitHeroRatio'),
      remain: document.getElementById('habitHeroRemain'),
      streak: document.getElementById('habitHeroStreak'),
      barWrap: document.getElementById('habitHeroBarWrap'),
      bar: document.getElementById('habitHeroBar'),
      done: document.getElementById('habitHeroDone'),
      pending: document.getElementById('habitHeroPending'),
      points: document.getElementById('habitHeroPoints'),
      pet: document.getElementById('habitHeroPet'),
    };
  }

  function renderHero() {
    const h = heroEls();
    if (!h) return;
    if (state.isParent) {
      h.root.hidden = true;
      return;
    }
    h.root.hidden = false;

    const limitOf = (x) => x.daily_limit || 3;
    const total = state.habits.length;
    const done = state.habits.filter((x) => (x.today_count || 0) >= limitOf(x)).length;
    const pending = state.habits.filter((x) => (x.pending_count || 0) > 0 && (x.today_count || 0) < limitOf(x)).length;
    const earnable = state.habits.reduce((sum, x) => {
      const remaining = Math.max(0, limitOf(x) - (x.today_count || 0) - (x.pending_count || 0));
      return sum + remaining * (x.points || 0);
    }, 0);
    const subs = state.habits.reduce((sum, x) => sum + Math.min((x.today_count || 0) + (x.pending_count || 0), limitOf(x)), 0);
    const subTotal = state.habits.reduce((sum, x) => sum + limitOf(x), 0);
    const left = Math.max(0, subTotal - subs);
    const pct = subTotal === 0 ? 0 : Math.round((subs / subTotal) * 100);

    h.ratio.textContent = `${subs}/${subTotal} 次`;
    // 固定模板 + 数字，不含用户输入；innerHTML 只为保留 <b> 强调
    h.remain.innerHTML = total === 0
      ? '这个分类还没有习惯'
      : left > 0
        ? `还差 <b>${left}</b> 次就全部完成`
        : '今日打卡全部完成，太棒了！';
    h.bar.style.width = `${pct}%`;
    h.barWrap.setAttribute('aria-valuenow', String(pct));
    h.done.textContent = done;
    h.pending.textContent = pending;
    h.points.textContent = `+${earnable}`;

    // 最长连续天数：取当前分类里 streak 最大的那个
    const bestStreak = state.habits.reduce((max, x) => Math.max(max, x.streak || x.current_streak || 0), 0);
    if (bestStreak > 0) {
      h.streak.hidden = false;
      h.streak.textContent = `最长连续 ${bestStreak} 天`;
    } else {
      h.streak.hidden = true;
    }
  }

  /**
   * 绑定家长管理按钮事件（编辑/删除）
   */
  function bindManageEvents() {
    el.habitsList.querySelectorAll('[data-action="edit"]').forEach((btn) => {
      btn.addEventListener('click', () => showEditHabitModal(parseInt(btn.dataset.habitId, 10)));
    });
    el.habitsList.querySelectorAll('[data-action="del"]').forEach((btn) => {
      btn.addEventListener('click', () => deleteHabit(parseInt(btn.dataset.habitId, 10)));
    });
  }

  /**
   * 绑定打卡按钮事件
   */
  function bindCheckinEvents() {
    // 多次打卡：所有未禁用（未达上限）的打卡按钮都可点
    el.habitsList.querySelectorAll('.habit-checkin-btn:not([disabled])').forEach((btn) => {
      btn.addEventListener('click', () => {
        const habitId = parseInt(btn.dataset.habitId, 10);
        checkinHabit(habitId, btn);
      });
    });
    el.habitsList.querySelectorAll('.pending-cancel-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        confirmCancelSubmission('habit', parseInt(btn.dataset.recordId, 10));
      });
    });
  }

  function confirmCancelSubmission(kind, recordId) {
    const key = `${kind}:${recordId}`;
    if (state.cancellingIds.has(key)) return;
    state.cancellingIds.add(key);
    showModal({
      title: '撤销待审核记录',
      content: '<p style="text-align:center;">确定撤销这次打卡吗？撤销后可以重新打卡。</p>',
      confirmText: '撤销',
      danger: true,
      onConfirm: () => cancelSubmission(kind, recordId, key),
      onCancel: () => state.cancellingIds.delete(key),
    });
  }

  async function cancelSubmission(kind, recordId, key) {
    try {
      await api.post(`/reviews/${kind}/${recordId}/cancel`, {});
      showToast('已撤销，可以重新打卡', 'success');
      await loadHabits();
    } catch (error) {
      showToast(error.message || '撤销失败', 'error');
      if (error.status === 409) await loadHabits();
    } finally {
      state.cancellingIds.delete(key);
    }
  }

  /* ============================================================
     家长管理：添加/编辑/删除习惯
     ============================================================ */

  /**
   * 家长：显示添加习惯弹窗
   */
  function showAddHabitModal() {
    showHabitFormModal(null);
  }

  /**
   * 家长：显示编辑习惯弹窗
   */
  function showEditHabitModal(habitId) {
    const habit = state.habits.find((h) => h.id === habitId);
    if (!habit) return;
    showHabitFormModal(habit);
  }

  /**
   * 家长：习惯表单弹窗（添加/编辑共用）
   * @param {Object|null} habit - 编辑时传入，新增传 null
   */
  function showHabitFormModal(habit) {
    const isEdit = !!habit;
    const formHtml = `
      <div style="display:flex;flex-direction:column;gap:12px;">
        <div>
          <label style="font-size:13px;color:#666;">习惯名称 <span style="color:#E53935;">*</span></label>
          <input type="text" class="input-field" id="habitName" value="${esc(habit?.name || '')}" maxlength="100" placeholder="如：每天练琴 20 分钟">
        </div>
        <div>
          <label style="font-size:13px;color:#666;">分类 <span style="color:#E53935;">*</span></label>
          <select class="input-field" id="habitCategory">
            <option value="study" ${habit?.category === 'study' ? 'selected' : ''}>📚 学习</option>
            <option value="life" ${habit?.category === 'life' ? 'selected' : ''}>🍽 生活</option>
            <option value="sport" ${habit?.category === 'sport' ? 'selected' : ''}>🏃 运动</option>
          </select>
        </div>
        <div>
          <label style="font-size:13px;color:#666;">图标（点选或自定义）</label>
          <div id="habitIconPresets" style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:8px;">
            ${PRESET_ICONS.map((ic) => `
              <button type="button" data-icon="${ic}"
                style="width:38px;height:38px;font-size:20px;border:2px solid #E0E0E0;border-radius:8px;background:#fff;cursor:pointer;${habit?.icon === ic ? 'border-color:#5DC7F5;background:#EAF6FE;' : ''}">${ic}</button>`).join('')}
          </div>
          <input type="text" class="input-field" id="habitIcon" value="${esc(habit?.icon || '⭐')}" maxlength="50" placeholder="⭐ 也可以自己输入">
        </div>
        <div>
          <label style="font-size:13px;color:#666;">说明（选填）</label>
          <textarea class="input-field" id="habitDesc" rows="2" maxlength="500" placeholder="习惯的具体要求">${esc(habit?.description || '')}</textarea>
        </div>
        <div style="display:flex;gap:12px;">
          <div style="flex:1;">
            <label style="font-size:13px;color:#666;">每次积分</label>
            <input type="number" class="input-field" id="habitPoints" value="${habit?.points ?? 10}" min="1" max="100">
          </div>
          <div style="flex:1;">
            <label style="font-size:13px;color:#666;">每日上限（次）</label>
            <input type="number" class="input-field" id="habitDailyLimit" value="${habit?.daily_limit ?? 3}" min="1" max="20">
          </div>
        </div>
      </div>
    `;
    showModal({
      title: isEdit ? '编辑习惯' : '添加习惯',
      content: formHtml,
      confirmText: isEdit ? '保存' : '添加',
      onConfirm: () => submitHabitForm(habit),
    });

    // 图标点选走事件委托（原为内联 onclick，CSP 收紧后不再执行）
    const iconPresets = document.getElementById('habitIconPresets');
    if (iconPresets) {
      iconPresets.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-icon]');
        if (btn) window.__pickHabitIcon(btn.dataset.icon);
      });
    }
  }

  /**
   * 家长：提交习惯表单
   */
  async function submitHabitForm(habit) {
    const name = document.getElementById('habitName').value.trim();
    const category = document.getElementById('habitCategory').value;
    const icon = document.getElementById('habitIcon').value.trim() || '⭐';
    const description = document.getElementById('habitDesc').value.trim();
    const points = parseInt(document.getElementById('habitPoints').value, 10) || 10;
    const daily_limit = parseInt(document.getElementById('habitDailyLimit').value, 10) || 3;
    if (!name) {
      showToast('请填写习惯名称', 'error');
      return;
    }
    try {
      showLoading('保存中...');
      if (habit) {
        await api.put(`/habits/${habit.id}`, { name, category, icon, description, points, daily_limit });
      } else {
        await api.post('/habits', { name, category, icon, description, points, daily_limit });
      }
      hideLoading();
      closeModal();
      showToast(habit ? '习惯已更新' : '习惯已添加', 'success');
      loadHabits();
    } catch (error) {
      hideLoading();
      showToast(error.message || '保存失败', 'error');
    }
  }

  /**
   * 家长：删除习惯
   */
  async function deleteHabit(habitId) {
    const habit = state.habits.find((h) => h.id === habitId);
    if (!habit) return;
    const confirmed = await new Promise((resolve) => {
      showModal({
        title: '删除习惯',
        content: `<p style="text-align:center;">确定删除「${esc(habit.name)}」吗？孩子的打卡记录会保留。</p>`,
        confirmText: '删除',
        danger: true,
        onConfirm: () => resolve(true),
        onCancel: () => resolve(false),
      });
    });
    if (!confirmed) return;
    try {
      await api.del(`/habits/${habitId}`);
      showToast('习惯已删除', 'success');
      loadHabits();
    } catch (error) {
      showToast(error.message || '删除失败', 'error');
    }
  }

  /* ============================================================
     打卡操作
     ============================================================ */

  /**
   * 打卡
   * @param {number} habitId - 习惯ID
   * @param {HTMLElement} btn - 按钮元素
   */
  async function checkinHabit(habitId, btn) {
    // 防重复提交
    if (state.checkinIngIds.has(habitId)) return;
    state.checkinIngIds.add(habitId);

    // 按钮加载态
    btn.classList.add('btn-loading');

    try {
      // POST /api/habits/:id/checkin
      const res = await api.post(`/habits/${habitId}/checkin`, {});

      // 更新本地习惯状态（打卡→pending 待审核，计入次数防继续点）
      const habit = state.habits.find((h) => h.id === habitId);
      if (habit) {
        habit.checked_today = true;
        habit.isChecked = true;
        habit.is_checked_today = true;
        habit.pending_count = (habit.pending_count || 0) + 1;
        if (res.record_id) {
          habit.pending_records = [
            { id: res.record_id, created_at: new Date().toISOString() },
            ...(habit.pending_records || []),
          ];
        }
      }

      // 重新渲染
      renderHabits();

      // 打卡成功动画（粒子特效）
      const card = el.habitsList.querySelector(`[data-habit-id="${habitId}"]`);
      if (card) {
        card.classList.add('checkin-success');
        setTimeout(() => card.classList.remove('checkin-success'), 500);
        burstParticles(card);
      }

      // 提示成功（审核模式：打卡积分和徽章待家长审核通过后到账）
      showToast(res.message || '打卡成功，等待家长审核', 'success');

      // 得分反馈（批次3）：金币胶囊弹跳 + hero 小狐狸开心两下
      if (window.ui && typeof ui.celebrate === 'function') ui.celebrate('#habitHeroPet');

      // 刷新周统计和徽章
      loadWeekStats();
      loadBadges();
    } catch (error) {
      showToast(error.message || '打卡失败', 'error');
      btn.classList.remove('btn-loading');
    } finally {
      state.checkinIngIds.delete(habitId);
    }
  }

  /**
   * 粒子爆发动画
   */
  function burstParticles(anchorEl) {
    const rect = anchorEl.getBoundingClientRect();
    const centerX = rect.left + rect.width / 2;
    const centerY = rect.top + rect.height / 2;
    const colors = ['#FFD54F', '#FF8A65', '#5DC7F5', '#7DDBA8', '#B39DDB'];

    for (let i = 0; i < 12; i++) {
      const particle = document.createElement('div');
      particle.className = 'checkin-particle';
      particle.style.left = `${centerX}px`;
      particle.style.top = `${centerY}px`;
      particle.style.background = colors[i % colors.length];

      const angle = (Math.PI * 2 * i) / 12;
      const distance = 60 + Math.random() * 40;
      particle.style.setProperty('--tx', `${Math.cos(angle) * distance}px`);
      particle.style.setProperty('--ty', `${Math.sin(angle) * distance}px`);

      document.body.appendChild(particle);
      setTimeout(() => particle.remove(), 800);
    }
  }

  /* ============================================================
     周统计柱状图
     ============================================================ */

  /**
   * 加载周打卡统计
     */
  async function loadWeekStats() {
    try {
      // 获取当前用户
      const user = auth.getUser();
      const childId = user ? user.id : null;

      // GET /api/habits/statistics?child_id=&period=week
      const res = await api.get('/habits/statistics', {
        child_id: childId,
        period: 'week',
      });

      // 兼容返回格式
      let stats = [];
      if (res && Array.isArray(res.stats)) {
        stats = res.stats;
      } else if (res && Array.isArray(res.data)) {
        stats = res.data;
      } else if (Array.isArray(res)) {
        stats = res;
      } else if (res && res.statistics && Array.isArray(res.statistics)) {
        stats = res.statistics;
      } else if (res && res.statistics && Array.isArray(res.statistics.daily)) {
        // 实际返回: { statistics: { daily: [...] } }
        stats = res.statistics.daily;
      }

      state.weekStats = stats;
      renderWeekStats();
    } catch (error) {
      // 统计加载失败不影响主功能，静默处理
      console.warn('周统计加载失败:', error);
      renderWeekStatsEmpty();
    }
  }

  /**
   * 渲染周统计柱状图
   */
  function renderWeekStats() {
    const today = helpers.getToday();
    const config = CATEGORY_CONFIG[state.currentCategory] || CATEGORY_CONFIG.study;

    // 生成最近7天数据
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const dateStr = helpers.getDateBefore(i);
      const stat = state.weekStats.find((s) => {
        const d = s.date || s.day;
        return d === dateStr;
      });
      const count = stat ? (stat.count || stat.checkin_count || stat.value || 0) : 0;
      days.push({
        date: dateStr,
        count: count,
        isToday: dateStr === today,
        weekday: getWeekdayName(dateStr),
      });
    }

    // 计算最大值用于柱高比例
    const maxCount = Math.max(...days.map((d) => d.count), 1);

    // 显示统计周期
    el.statsPeriod.textContent = `${days[0].weekday} - ${days[6].weekday}`;

    // 渲染柱状图（柱高用 px 精确计算：最高柱 100px，避免被上下标签挤压）
    const html = days.map((d) => {
      const barHeight = d.count > 0 ? Math.max(10, Math.round((d.count / maxCount) * 100)) : 4;
      const barClass = d.count > 0
        ? `chart-bar ${config.barClass} ${d.isToday ? 'today' : ''}`
        : `chart-bar bar-empty ${d.isToday ? 'today' : ''}`;
      const valueText = d.count > 0 ? d.count : '';
      const labelClass = d.isToday ? 'chart-bar-label today-label' : 'chart-bar-label';

      return `
        <div class="chart-bar-item">
          <div class="chart-bar-value">${valueText}</div>
          <div class="${barClass}" style="height: ${barHeight}px;"></div>
          <div class="${labelClass}">${d.isToday ? '今天' : d.weekday}</div>
        </div>
      `;
    }).join('');

    el.statsChart.innerHTML = html;
  }

  /**
   * 渲染空统计（加载失败时）
   */
  function renderWeekStatsEmpty() {
    const today = helpers.getToday();
    let html = '';
    for (let i = 6; i >= 0; i--) {
      const dateStr = helpers.getDateBefore(i);
      const isToday = dateStr === today;
      html += `
        <div class="chart-bar-item">
          <div class="chart-bar-value"></div>
          <div class="chart-bar bar-empty ${isToday ? 'today' : ''}" style="height:4px;"></div>
          <div class="chart-bar-label ${isToday ? 'today-label' : ''}">${isToday ? '今天' : getWeekdayName(dateStr)}</div>
        </div>
      `;
    }
    el.statsPeriod.textContent = '本周';
    el.statsChart.innerHTML = html;
  }

  /* ============================================================
     每日签到（仅儿童端）
     ============================================================ */

  async function loadCheckinStatus() {
    if (state.isParent) return;
    try {
      state.checkin = await api.get('/checkin/status');
      renderCheckin();
    } catch (error) {
      console.warn('签到状态加载失败:', error);
      if (el.checkinToggle) el.checkinToggle.hidden = true;
      if (el.checkinPanel) el.checkinPanel.hidden = true;
    }
  }

  function renderCheckin() {
    const data = state.checkin;
    if (!data || !el.checkinToggle) return;

    el.checkinToggle.hidden = false;

    const checked = !!data.checked_in_today;
    el.checkinState.textContent = checked ? '已签' : '未签';
    el.checkinToggle.classList.toggle('is-done', checked);

    el.checkinStreak.textContent = `连续签到 ${data.current_streak} 天`
      + (checked ? ' · 今日已签到' : '');

    // 7 天奖励条
    const rewards = Array.isArray(data.rewards) ? data.rewards : [];
    el.checkinRewards.innerHTML = rewards.map((points, index) => {
      const day = index + 1;
      const isNext = day === data.next_reward_day;
      const cls = isNext ? ' is-next' : '';
      const label = isNext ? (checked ? '明天' : '今天') : `第${day}天`;
      return `
        <div class="checkin-reward${cls}" role="listitem">
          <span class="checkin-reward-day">${label}</span>
          <span class="checkin-reward-points">+${points}</span>
        </div>`;
    }).join('');

    // 本月签到日历
    const yearMonth = data.month?.year_month || data.today?.slice(0, 7);
    if (!yearMonth) {
      el.checkinCalendar.innerHTML = '';
      return;
    }
    const [year, month] = yearMonth.split('-').map(Number);
    const checkedSet = new Set(data.month?.dates || []);
    const startPad = new Date(year, month - 1, 1).getDay();
    const daysInMonth = new Date(year, month, 0).getDate();
    const heads = ['日', '一', '二', '三', '四', '五', '六'];

    let cells = heads.map((name) => `<span class="checkin-cal-head">${name}</span>`).join('');
    for (let i = 0; i < startPad; i += 1) {
      cells += '<span class="checkin-cal-cell is-empty"></span>';
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      const dateStr = `${yearMonth}-${String(day).padStart(2, '0')}`;
      const isChecked = checkedSet.has(dateStr);
      const isToday = dateStr === data.today;
      cells += `<span class="checkin-cal-cell${isChecked ? ' is-checked' : ''}${isToday ? ' is-today' : ''}" title="${dateStr}">${day}</span>`;
    }
    el.checkinCalendar.innerHTML = `<div class="checkin-cal-grid">${cells}</div>`;
  }

  /** 展开 / 收起每日签到详情（唯一入口在 hero 标题旁） */
  function toggleCheckinPanel() {
    if (!el.checkinPanel || !el.checkinToggle) return;
    const willExpand = el.checkinPanel.hidden;
    el.checkinPanel.hidden = !willExpand;
    el.checkinToggle.setAttribute('aria-expanded', String(willExpand));
  }

  /**
   * 查看今日习惯后自动签到
   * 只有习惯列表成功加载且确实有习惯时才触发，避免打开页面就空手拿积分。
   */
  async function maybeAutoCheckin() {
    if (state.isParent || state.checkingIn) return;
    if (!state.habits.length) return;
    if (!state.checkin) await loadCheckinStatus();
    if (!state.checkin || state.checkin.checked_in_today) return;
    await doDailyCheckin();
  }

  async function doDailyCheckin() {
    if (state.checkingIn) return;
    if (state.checkin && state.checkin.checked_in_today) return;

    state.checkingIn = true;
    if (el.checkinState) el.checkinState.textContent = '签到中...';

    try {
      const data = await api.post('/checkin', {});
      showToast(data.message || '签到成功', 'success');
      if (window.ui && typeof ui.celebrate === 'function') ui.celebrate('#habitHeroPet');
    } catch (error) {
      // 并发或重复签到时静默失败，重新拉取状态即可，不打断孩子查看习惯
      console.warn('自动签到失败:', error);
    } finally {
      state.checkingIn = false;
      await loadCheckinStatus();
    }
  }

  /* ============================================================
     徽章展示
     ============================================================ */

  /**
   * 加载徽章数据
   */
  async function loadBadges() {
    try {
      // 统一从后端徽章接口获取（系统预设 + 家长自定义，含解锁状态）
      const user = auth.getUser();
      const childId = user ? user.id : null;

      const params = {};
      if (state.isParent && childId) {
        // 家长：默认第一个孩子（调用方传入）
        params.child_id = childId;
      }

      const res = await api.get('/badges', params);
      const data = res?.data || res || {};
      const badges = data.badges || [];
      if (badges.length === 0) {
        // 兜底：无徽章配置时显示空
        state.badges = [];
        renderBadges();
        return;
      }
      state.badges = badges.map((b) => ({
        id: b.id,
        name: b.name,
        desc: b.description,
        icon: b.icon || '🏅',
        threshold: b.requirement_value,
        type: b.requirement_type,
        unlocked: !!b.unlocked,
        custom: !!b.custom,
        points_reward: b.points_reward,
      }));
      renderBadges();
    } catch (error) {
      // 徽章加载失败，使用全部未解锁状态
      state.badges = [];
      renderBadges();
    }
  }

  /**
   * 渲染徽章网格
   */
  function renderBadges() {
    const html = state.badges.map((badge) => {
      const iconHtml = badge.unlocked
        ? `<div class="badge-icon">${badge.icon ? `<span style="font-size:28px;">${badge.icon}</span>` : '🏅'}</div>`
        : `<div class="badge-icon"><svg width="24" height="24" viewBox="0 0 24 24" fill="#9E9E9E"><path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zM9 6c0-1.66 1.34-3 3-3s3 1.34 3 3v2H9V6z"/></svg></div>`;

      return `
        <div class="badge-item ${badge.unlocked ? 'unlocked' : 'locked'}">
          ${iconHtml}
          <div class="badge-name">${esc(badge.name)}</div>
          <div class="badge-desc">${esc(badge.desc)}</div>
        </div>
      `;
    }).join('');

    el.badgesGrid.innerHTML = html;
  }

  /**
   * 新徽章解锁弹窗
   */
  function showNewBadgeModal(badge) {
    const badgeName = badge.name || badge.title || '新徽章';
    const badgeDesc = badge.desc || badge.description || '';
    const badgeIcon = badge.icon || '🏅';

    const content = `
      <div class="new-badge-display">
        <div class="badge-icon">
          <span style="font-size:40px;">${badgeIcon}</span>
        </div>
        <div class="new-badge-title">🎉 解锁新徽章！</div>
        <div class="new-badge-title">${esc(badgeName)}</div>
        <div class="new-badge-desc">${esc(badgeDesc)}</div>
      </div>
    `;

    showModal({
      title: '恭喜获得新徽章',
      content: content,
      confirmText: '太棒了',
      showCancel: false,
    });
  }

  /**
   * 家长：徽章管理弹窗（列表 + 自定义徽章增删改）
   */
  async function showBadgeManageModal() {
    try {
      const res = await api.get('/badges', {});
      const data = res?.data || res || {};
      const badges = data.badges || [];
      const customBadges = badges.filter((b) => b.custom);
      const listHtml = badges.length === 0
        ? '<p style="text-align:center;color:#999;padding:20px;">暂无徽章</p>'
        : badges.map((b) => `
            <div style="display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid #f0f0f0;">
              <span style="font-size:24px;">${esc(b.icon || '🏅')}</span>
              <div style="flex:1;">
                <div style="font-weight:600;font-size:14px;">${esc(b.name)} ${b.custom ? '<span style="font-size:11px;color:#5DC7F5;border:1px solid #5DC7F5;border-radius:4px;padding:0 4px;">自定义</span>' : ''}</div>
   <div style="font-size:12px;color:#999;">${esc(b.description || '')} · ${esc(b.requirement_type)}≥${b.requirement_value} · +${b.points_reward}分</div>
 </div>
  ${b.custom
    ? `<button type="button" class="btn-mini-primary" data-badge-edit="${b.id}">编辑</button>
  <button type="button" class="btn-mini-danger" data-badge-del="${b.id}">删除</button>`
    : '<span style="font-size:11px;color:#999;white-space:nowrap;">系统徽章</span>'}
  </div>`).join('');
      const formHtml = `
        <div id="badgeManageRoot" style="display:flex;flex-direction:column;gap:10px;max-height:60vh;overflow-y:auto;padding-right:4px;">
          <div style="background:#f7f9fc;border-radius:8px;padding:10px;font-size:12px;color:#666;">
            系统徽章自动解锁；您创建的<b>自定义徽章</b>只对您的孩子生效，孩子打卡/做任务达到条件后自动解锁。
          </div>
          <div style="font-weight:600;font-size:14px;margin-top:4px;">全部徽章（${badges.length}）</div>
          ${listHtml}
          <button class="btn-primary btn-sm" id="badgeAddBtn" style="margin-top:6px;">➕ 创建自定义徽章</button>
        </div>`;
      showModal({
        title: '🏅 徽章管理',
        content: formHtml,
        confirmText: '完成',
        showCancel: false,
      });
      document.getElementById('badgeAddBtn')?.addEventListener('click', () => showBadgeEditModal(null));

      // 编辑/删除按钮改用事件委托（原为内联 onclick，CSP 收紧后不再执行）
      const manageRoot = document.getElementById('badgeManageRoot');
      if (manageRoot) {
        manageRoot.addEventListener('click', (e) => {
          const editBtn = e.target.closest('[data-badge-edit]');
          if (editBtn) {
            window.__editBadge(Number(editBtn.dataset.badgeEdit));
            return;
          }
          const delBtn = e.target.closest('[data-badge-del]');
          if (delBtn) window.__delBadge(Number(delBtn.dataset.badgeDel));
        });
      }
    } catch (e) {
      showToast('徽章加载失败: ' + (e.message || ''), 'error');
    }
  }

  /**
   * 徽章创建/编辑：独立弹窗（二级菜单）
   */
  function showBadgeEditModal(badge) {
    const isEdit = !!badge;
    const formHtml = `
      <div style="display:flex;flex-direction:column;gap:8px;">
        <input type="text" class="input-field" id="bdgName" value="${esc(badge?.name || '')}" placeholder="徽章名称，如：早起冠军" maxlength="50">
        <div>
          <label style="font-size:12px;color:#666;">图标（点选或自定义）</label>
          <div id="bdgIconPresets" style="display:flex;flex-wrap:wrap;gap:6px;margin:6px 0;">
            ${BADGE_PRESET_ICONS.map((ic) => `
              <button type="button" data-bicon="${ic}"
                style="width:34px;height:34px;font-size:18px;border:2px solid #E0E0E0;border-radius:8px;background:#fff;cursor:pointer;${badge?.icon === ic ? 'border-color:#5DC7F5;background:#EAF6FE;' : ''}">${ic}</button>`).join('')}
          </div>
          <input type="text" class="input-field" id="bdgIcon" value="${esc(badge?.icon || '')}" placeholder="也可以自己输入，如：🌟" maxlength="10">
        </div>
        <input type="text" class="input-field" id="bdgDesc" value="${esc(badge?.description || '')}" placeholder="说明，如：连续7天早起" maxlength="100">
        <div style="display:flex;gap:8px;">
          <select class="input-field" id="bdgType" style="flex:1;">
            <option value="habit_streak" ${badge?.requirement_type === 'habit_streak' ? 'selected' : ''}>习惯连续打卡(天)</option>
            <option value="questions_answered" ${badge?.requirement_type === 'questions_answered' ? 'selected' : ''}>答题数量(道)</option>
            <option value="tasks_completed" ${badge?.requirement_type === 'tasks_completed' ? 'selected' : ''}>完成任务(次)</option>
            <option value="wrong_questions_mastered" ${badge?.requirement_type === 'wrong_questions_mastered' ? 'selected' : ''}>错题攻克(道)</option>
            <option value="pet_level" ${badge?.requirement_type === 'pet_level' ? 'selected' : ''}>宠物等级(级)</option>
          </select>
          <input type="number" class="input-field" id="bdgValue" value="${badge?.requirement_value || 1}" min="1" style="width:80px;" placeholder="条件值">
        </div>
        <input type="number" class="input-field" id="bdgPoints" value="${badge?.points_reward || 20}" min="1" placeholder="奖励积分" style="width:120px;">
      </div>`;
    showModal({
      title: isEdit ? '✏️ 编辑徽章' : '🏅 创建自定义徽章',
      content: formHtml,
      confirmText: isEdit ? '保存修改' : '创建',
      onConfirm: async () => {
        const payload = {
          name: document.getElementById('bdgName')?.value.trim() || '',
          icon: document.getElementById('bdgIcon')?.value.trim() || '🏅',
          description: document.getElementById('bdgDesc')?.value.trim() || '',
          requirement_type: document.getElementById('bdgType')?.value || 'habit_streak',
          requirement_value: parseInt(document.getElementById('bdgValue')?.value, 10) || 1,
          points_reward: parseInt(document.getElementById('bdgPoints')?.value, 10) || 20,
        };
        if (!payload.name) {
          showToast('请填写徽章名称', 'error');
          setTimeout(() => showBadgeEditModal(badge), 300);
          return;
        }
        try {
          if (badge) {
            await api.put(`/badges/${badge.id}`, payload);
          } else {
            await api.post('/badges', payload);
          }
          showToast(badge ? '徽章已更新' : '徽章已创建', 'success');
          showBadgeManageModal();
        } catch (e) {
          showToast('保存失败: ' + (e.message || ''), 'error');
          setTimeout(() => showBadgeEditModal(badge), 300);
        }
      },
    });

    // 徽章图标点选走事件委托（原为内联 onclick，CSP 收紧后不再执行）
    const badgeIcons = document.getElementById('bdgIconPresets');
    if (badgeIcons) {
      badgeIcons.addEventListener('click', (e) => {
        const btn = e.target.closest('button[data-bicon]');
        if (btn) window.__pickBadgeIcon(btn.dataset.bicon);
      });
    }
  }

  // 弹窗内事件委托回调（原由内联 onclick 调用，现由上方委托触发）
  window.__editBadge = (id) => {
    api.get('/badges', {}).then((res) => {
      const data = res?.data || res || {};
      const badge = (data.badges || []).find((b) => b.id === id);
      if (badge) showBadgeEditModal(badge);
      else showToast('徽章不存在', 'error');
    });
  };
  window.__delBadge = (id) => {
    // 用项目内弹窗确认（WebView 壳不支持原生 confirm）
    showModal({
      title: '删除徽章',
      content: '<p style="text-align:center;">确定删除该徽章吗？删除后孩子无法再解锁它。</p>',
      confirmText: '删除',
      danger: true,
      onConfirm: async () => {
        try {
          await api.delete(`/badges/${id}`);
          showToast('徽章已删除', 'success');
          closeModal();
          showBadgeManageModal();
        } catch (e) {
          showToast('删除失败: ' + (e.message || ''), 'error');
        }
      },
    });
  };

  // 全局图标选择（表单内联 onclick 使用）：更新输入框 + 高亮选中
  window.__pickHabitIcon = (icon) => {
    const input = document.getElementById('habitIcon');
    if (input) input.value = icon;
    document.querySelectorAll('#habitIconPresets button').forEach((btn) => {
      const active = btn.dataset.icon === icon;
      btn.style.borderColor = active ? '#5DC7F5' : '#E0E0E0';
      btn.style.background = active ? '#EAF6FE' : '#fff';
    });
  };

  // 徽章图标选择（点选写入 bdgIcon 输入框 + 高亮）
  window.__pickBadgeIcon = (icon) => {
    const input = document.getElementById('bdgIcon');
    if (input) input.value = icon;
    document.querySelectorAll('#bdgIconPresets button').forEach((btn) => {
      const active = btn.dataset.bicon === icon;
      btn.style.borderColor = active ? '#5DC7F5' : '#E0E0E0';
      btn.style.background = active ? '#EAF6FE' : '#fff';
    });
  };

  /* ============================================================
     分类切换
     ============================================================ */
  function switchCategory(category) {
    state.currentCategory = category;

    // 更新Tab高亮
    el.categoryTabs.querySelectorAll('.category-tab').forEach((tab) => {
      tab.classList.toggle('active', tab.dataset.category === category);
      tab.setAttribute('aria-selected', String(tab.dataset.category === category));
    });

    // 重新加载该分类的数据
    loadHabits();
    loadWeekStats();
  }

  /* ============================================================
     初始化
     ============================================================ */
  function init() {
    // 登录校验
    if (!auth.requireAuth()) return;

    // 渲染导航栏
    renderNav({ container: '#nav-container' });
    // 家长看到「习惯管理」，孩子看到「好习惯养成」（同一 URL）
    if (window.roleCopy) roleCopy.applyRoleCopy('habits');

    // 家长模式：显示添加习惯按钮；隐藏儿童统计/徽章区
    const isParent = auth.isParent();
    state.isParent = isParent;

    // 今日打卡 hero 右上角的小狐狸（仅儿童端，失败静默）
    if (!isParent && window.ui && typeof ui.loadHeroPet === 'function') {
      ui.loadHeroPet('#habitHeroPet');
    }
    // 每日签到（仅儿童端）：入口在 hero 标题旁，点击展开详情
    if (!isParent) {
      el.checkinToggle?.addEventListener('click', toggleCheckinPanel);
      loadCheckinStatus();
    }
    const bar = document.getElementById('habitManageBar');
    if (bar) bar.style.display = isParent ? 'block' : 'none';
    if (isParent) {
      document.getElementById('btnAddHabit')?.addEventListener('click', showAddHabitModal);
      document.getElementById('btnManageBadges')?.addEventListener('click', showBadgeManageModal);
      const statsSection = document.getElementById('statsCard');
      if (statsSection) statsSection.style.display = 'none';
      const badgesSection = document.getElementById('badgesSection');
      if (badgesSection) badgesSection.style.display = 'none';
    }

    // 分类Tab切换事件
    el.categoryTabs.querySelectorAll('.category-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        switchCategory(tab.dataset.category);
      });
    });

    // 加载初始数据
    loadHabits();
    loadWeekStats();
    loadBadges();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

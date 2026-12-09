/**
 * 任务清单页面逻辑 tasks.js
 * 米奇学习大闯关
 *
 * 功能：
 * 1. 加载任务列表（今日/全部），显示完成状态
 * 2. 儿童勾选完成任务（调 complete 接口）
 * 3. 家长新增/编辑/删除任务
 * 4. 防重复勾选（前端禁用 + 后端校验）
 * 5. 按日期筛选
 */


(function () {
  'use strict';

  /* ============================================================
     状态变量
     ============================================================ */
  const state = {
    currentTab: 'today',     // 'today' | 'all'
    tasks: [],               // 任务列表
    filterDate: null,        // 筛选日期（全部任务tab用）
    isParent: false,         // 是否家长角色
    completingIds: new Set(), // 正在提交完成的任务ID（防重复）
    cancellingIds: new Set(), // 正在撤销的待审核记录（防重复）
    selectedDate: null,      // 日历选中日期（YYYY-MM-DD）
    calendarMonth: null,     // 日历当前显示月份（YYYY-MM）
    scheduledTasks: [],      // 全部任务（家长：日历角标聚合用）
  };
  let sortableList = null;

  /* ============================================================
     DOM 元素引用
     ============================================================ */
  const el = {
    tasksList: document.getElementById('tasksList'),
    tabToday: document.getElementById('tabToday'),
    tabAll: document.getElementById('tabAll'),
    parentActions: document.getElementById('parentActions'),
    dateFilter: document.getElementById('dateFilter'),
    dateFilterInput: document.getElementById('dateFilterInput'),
    taskCalendar: document.getElementById('taskCalendar'),
    calTitle: document.getElementById('calTitle'),
    calDays: document.getElementById('calDays'),
    calPrev: document.getElementById('calPrev'),
    calNext: document.getElementById('calNext'),
    addTaskBtn: document.getElementById('addTaskBtn'),
    overviewTotal: document.getElementById('overviewTotal'),
    overviewDone: document.getElementById('overviewDone'),
    overviewPending: document.getElementById('overviewPending'),
    overviewPoints: document.getElementById('overviewPoints'),
    tasksListHint: document.getElementById('tasksListHint'),
  };

  /* ============================================================
     工具函数
     ============================================================ */

  /**
   * HTML 转义
   */
  function esc(str) {
    if (window.helpers && helpers.escapeHtml) return helpers.escapeHtml(str);
    if (str == null) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /**
   * 分类中文名映射
   */
  function getCategoryName(cat) {
    const map = { study: '学习', life: '生活', exercise: '运动', other: '其他' };
    return map[cat] || cat || '其他';
  }

  /**
   * 分类 CSS 类名
   */
  function getCategoryClass(cat) {
    const map = { study: 'cat-study', life: 'cat-life', exercise: 'cat-exercise' };
    return map[cat] || 'cat-study';
  }

  /**
   * 重复类型中文名
   */
  function getRepeatName(type) {
    const map = { none: '单次', daily: '每日', weekly: '每周' };
    return map[type] || '单次';
  }

  /* ============================================================
     加载任务列表
     ============================================================ */

  /**
   * 日期工具：Date → YYYY-MM-DD（本地时区，避免 pg 返回 UTC 的偏移）
   */
  function fmtDateStr(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  /** 把接口返回的日期字段（可能是 Date/ISO 字符串）转成本地 YYYY-MM-DD 字符串 */
  function toDateStr(v) {
    if (!v) return null;
    // 纯 YYYY-MM-DD（无时间部分）直接返回；带时间/T 的 ISO 串必须转本地时区
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
      return v;
    }
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : fmtDateStr(d);
  }

  function fmtRecordTime(value) {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  /** 加载家长全部任务（日历角标聚合） */
  async function loadScheduledTasks() {
    if (!state.isParent) return;
    try {
      const res = await api.get('/tasks');
      let tasks = [];
      if (Array.isArray(res)) tasks = res;
      else if (res && Array.isArray(res.tasks)) tasks = res.tasks;
      else if (res && Array.isArray(res.data)) tasks = res.data;
      state.scheduledTasks = tasks;
      renderCalendar();
    } catch (e) { /* 静默 */ }
  }

  /** 渲染月历 */
  function renderCalendar() {
    if (!el.calDays || !state.isParent) return;
    const [yy, mm] = state.calendarMonth.split('-').map(Number);
    const firstWeekday = (new Date(yy, mm - 1, 1).getDay() + 6) % 7; // 周一=0
    const daysInMonth = new Date(yy, mm, 0).getDate();
    const todayStr = helpers.getToday();
    const selectedStr = state.selectedDate;

    el.calTitle.textContent = `${yy}年${mm}月`;

    // 角标聚合：scheduled_date → 数量
    const badgeMap = {};
    state.scheduledTasks.forEach((t) => {
      const d = toDateStr(t.scheduled_date);
      if (d) badgeMap[d] = (badgeMap[d] || 0) + 1;
    });

    let html = '';
    for (let i = 0; i < firstWeekday; i++) html += '<div class="cal-day blank"></div>';
    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = `${state.calendarMonth}-${String(day).padStart(2, '0')}`;
      const cls = ['cal-day'];
      if (dateStr === todayStr) cls.push('today');
      if (dateStr === selectedStr) cls.push('selected');
      const badge = badgeMap[dateStr] || 0;
      html += `<button type="button" class="${cls.join(' ')}" data-date="${dateStr}" aria-label="${dateStr}${badge ? `，${badge} 个任务` : ''}" aria-pressed="${dateStr === selectedStr}">${day}${badge ? `<span class="cal-badge">${badge}</span>` : ''}</button>`;
    }
    el.calDays.innerHTML = html;
  }

  /** 点击日历日期 → 选中并刷新列表 */
  function selectCalendarDate(dateStr) {
    state.selectedDate = dateStr;
    state.filterDate = dateStr;
    if (el.dateFilterInput) el.dateFilterInput.value = dateStr;
    renderCalendar();
    loadTasks();
  }

  /**
   * 加载任务数据
   */
  async function loadTasks() {
    // 显示骨架屏
    showSkeleton();

    try {
      const params = {};
      const isParentAll = state.isParent && state.currentTab === 'all';
      if (!isParentAll) {
        // 家长"全部"tab 拉全量由前端按选中日期过滤；其余带 date 参数（后端已过滤指定日期任务）
        if (state.currentTab === 'today') {
          params.date = helpers.getToday();
        } else if (state.filterDate) {
          params.date = state.filterDate;
        }
      }

      // GET /api/tasks?date=&status=
      const res = await api.get('/tasks', params);

      // 兼容返回格式
      let tasks = [];
      if (Array.isArray(res)) {
        tasks = res;
      } else if (res && Array.isArray(res.tasks)) {
        tasks = res.tasks;
      } else if (res && Array.isArray(res.data)) {
        tasks = res.data;
      }

      // 家长"全部"tab：按选中日期过滤（每日任务 + 指定日期的任务）
      if (isParentAll && state.selectedDate) {
        tasks = tasks.filter((t) => {
          const sched = toDateStr(t.scheduled_date);
          return sched == null || sched === state.selectedDate;
        });
      }

      state.tasks = tasks;
      renderTasks();
      updateOverview();
    } catch (error) {
      showError(error, loadTasks);
    }
  }

  /**
   * 显示骨架屏
   */
  function showSkeleton() {
    let html = '';
    for (let i = 0; i < 4; i++) {
      html += `
        <div class="task-card">
          <div class="skeleton skeleton-circle" style="width:44px;height:44px;border-radius:12px;"></div>
          <div class="task-content" style="flex:1;">
            <div class="skeleton skeleton-line" style="width:60%;"></div>
            <div class="skeleton skeleton-line" style="width:90%;height:12px;"></div>
          </div>
          <div class="skeleton" style="width:88px;height:44px;border-radius:10px;"></div>
        </div>
      `;
    }
    el.tasksList.innerHTML = html;
  }

  /**
   * 显示错误
   */
  function showError(error, onRetry) {
    const msg = (error && error.message) ? error.message : '加载失败';
    if (window.ui && ui.showError) {
      ui.showError(el.tasksList, msg, onRetry);
    } else {
      el.tasksList.innerHTML = `<p class="text-danger" style="text-align:center;">${esc(msg)}</p>`;
    }
  }

  /* ============================================================
     渲染任务列表
     ============================================================ */

  function renderTasks() {
    if (state.tasks.length === 0) {
      const msg = state.currentTab === 'today'
        ? '今天还没有安排任务，先休息一下吧。'
        : '这个日期没有任务记录。';
      if (window.ui && ui.showEmpty) {
        ui.showEmpty(el.tasksList, msg,
          state.isParent ? '新增今天的任务' : '去每日一练',
          state.isParent ? openAddTaskModal : () => { window.location.href = 'daily-practice.html'; });
      } else {
        el.tasksList.innerHTML = `<p class="text-light" style="text-align:center;padding:40px;">${msg}</p>`;
      }
      return;
    }

    const html = state.tasks.map((task) => renderTaskCard(task)).join('');
    el.tasksList.innerHTML = html;

    // 绑定事件
    bindTaskEvents();
    if (!state.isParent && window.SortableList) {
      if (!sortableList) {
        sortableList = SortableList.init({
          container: el.tasksList,
          itemSelector: '.task-card',
          handleSelector: '.sort-handle',
          onReorder: async (ids) => {
            try {
              await api.put('/tasks/reorder', { ids: ids.map(Number) });
              const byId = new Map(state.tasks.map((task) => [String(task.id), task]));
              state.tasks = ids.map((id) => byId.get(String(id))).filter(Boolean);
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

  /**
   * 渲染单个任务卡片
   */
  function renderTaskCard(task) {
    const todayCount = task.today_count || 0;
    const pendingCount = task.pending_count || 0;
    const usedCount = todayCount + pendingCount;
    const dailyLimit = task.daily_limit || 3;
    const isCompleted = todayCount >= dailyLimit;
    const isPartial = usedCount > 0 && usedCount < dailyLimit;
    const isPending = pendingCount > 0;
    const taskId = task.id;
    const title = task.title || task.name || '未命名任务';
    const desc = task.description || task.desc || '';
    const points = task.points || 0;
    const repeatType = task.repeat_type || task.repeatType || 'none';
    const pendingRecords = state.isParent || !Array.isArray(task.pending_records) ? [] : task.pending_records;
    const pendingHtml = pendingRecords.length > 0 ? `
      <div class="pending-records">
        ${pendingRecords.map((record) => `
          <div class="pending-record">
            <span>${esc(fmtRecordTime(record.created_at))} · 待审核</span>
            <button type="button" class="pending-cancel-btn" data-record-id="${Number(record.id)}" aria-label="撤销 ${esc(fmtRecordTime(record.created_at))} 的提交">撤销</button>
          </div>`).join('')}
      </div>` : '';

    const schedDate = toDateStr(task.scheduled_date);
    let scheduleBadge = '';
    if (schedDate) {
      const [sY, sM, sD] = schedDate.split('-').map(Number);
      scheduleBadge = `<span class="task-schedule-badge">${sM}月${sD}日 · ${getRepeatName(repeatType)}</span>`;
    } else {
      scheduleBadge = `<span class="task-schedule-badge daily">每天</span>`;
    }

    const checkboxDisabled = state.isParent || usedCount >= dailyLimit;
    const checkboxClass = `task-checkbox task-complete-btn ${isCompleted ? 'checked' : isPartial ? 'partial' : ''} ${checkboxDisabled ? 'disabled' : ''}`;
    const actionLabel = isCompleted ? `已完成 ${todayCount}/${dailyLimit}`
      : usedCount >= dailyLimit ? `待审核 ${pendingCount}次`
        : usedCount > 0 ? '再完成一次' : '完成任务';
    const actionIcon = isCompleted ? '✓' : usedCount >= dailyLimit ? '⏳' : '+';
    const actionsHtml = state.isParent ? `
      <div class="task-actions">
        <button type="button" class="task-action-btn edit-btn" data-task-id="${taskId}" title="编辑" aria-label="编辑${esc(title)}">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
          </svg>
        </button>
        <button type="button" class="task-action-btn delete-btn" data-task-id="${taskId}" title="删除" aria-label="删除${esc(title)}">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="3 6 5 6 21 6"/>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
          </svg>
        </button>
      </div>
    ` : `
      <button type="button" class="${checkboxClass}" data-task-id="${taskId}" aria-label="${esc(title)}：${esc(actionLabel)}" ${checkboxDisabled ? 'disabled' : ''}>
        <span class="task-check-mark" aria-hidden="true">${actionIcon}</span>
        <span class="task-complete-label">${actionLabel}</span>
      </button>`;

    let statusBadge = '';
    if (isCompleted) statusBadge = `<span class="task-status-badge done">已完成 ${todayCount}/${dailyLimit}</span>`;
    else if (isPending) statusBadge = `<span class="task-status-badge pending">${usedCount}/${dailyLimit} · 待审核${pendingCount}次</span>`;
    else if (isPartial) statusBadge = `<span class="task-status-badge" aria-label="进行中 ${usedCount}/${dailyLimit}">${usedCount}/${dailyLimit}</span>`;
    else statusBadge = `<span class="task-status-badge">待完成 0/${dailyLimit}</span>`;

    return `
      <article class="task-card ${isCompleted ? 'completed' : ''} ${isPending ? 'is-pending' : ''} ${state.isParent ? '' : 'is-sortable'}" data-task-id="${taskId}">
        ${state.isParent ? '' : `<button type="button" class="sort-handle" aria-label="拖动调整${esc(title)}的顺序" title="按住拖动排序">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><circle cx="8" cy="5" r="1.6"/><circle cx="16" cy="5" r="1.6"/><circle cx="8" cy="12" r="1.6"/><circle cx="16" cy="12" r="1.6"/><circle cx="8" cy="19" r="1.6"/><circle cx="16" cy="19" r="1.6"/></svg>
        </button>`}
        <div class="task-icon" aria-hidden="true">📋</div>
        <div class="task-content">
          <div class="task-heading">
            <h3 class="task-title">${esc(title)}</h3>
            ${statusBadge}
          </div>
          <div class="task-meta">
            <p class="task-points-info">+${points}分·每日${dailyLimit}次</p>
            ${scheduleBadge}
          </div>
          ${desc ? `<p class="task-desc">${esc(desc)}</p>` : ''}
          ${pendingHtml}
        </div>
        ${actionsHtml}
        ${state.isParent ? '' : helpers.renderWeekRow(task.week)}
      </article>
    `;
  }

  /**
   * 绑定任务卡片事件
   */
  function bindTaskEvents() {
    // 勾选框点击（仅儿童）
    if (!state.isParent) {
      el.tasksList.querySelectorAll('.task-checkbox:not(.disabled)').forEach((cb) => {
        cb.addEventListener('click', () => {
          const taskId = parseInt(cb.dataset.taskId, 10);
          completeTask(taskId, cb);
        });
      });
      el.tasksList.querySelectorAll('.pending-cancel-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          confirmCancelSubmission('task', parseInt(btn.dataset.recordId, 10));
        });
      });
    }

    // 家长编辑/删除按钮
    if (state.isParent) {
      el.tasksList.querySelectorAll('.edit-btn').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const taskId = parseInt(btn.dataset.taskId, 10);
          openEditTaskModal(taskId);
        });
      });

      el.tasksList.querySelectorAll('.delete-btn').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const taskId = parseInt(btn.dataset.taskId, 10);
          confirmDeleteTask(taskId);
        });
      });
    }
  }

  /* ============================================================
     完成任务（儿童）
     ============================================================ */

  /**
   * 完成任务
   * @param {number} taskId - 任务ID
   * @param {HTMLElement} checkboxEl - 勾选框元素
   */
  async function completeTask(taskId, checkboxEl) {
    // 防重复提交
    if (state.completingIds.has(taskId)) return;
    state.completingIds.add(taskId);

    // 立即禁用勾选框，防止重复点击
    checkboxEl.classList.add('disabled');

    try {
      // POST /api/tasks/:id/complete
      // 返回 { points_earned, total_points }
      const res = await api.post(`/tasks/${taskId}/complete`, {});

      const pointsEarned = res.points_earned != null ? res.points_earned : (res.points || 0);
      const totalPoints = res.total_points != null ? res.total_points : null;

      // 更新本地任务状态（完成→pending 待审核，计入次数防继续点）
      const task = state.tasks.find((t) => t.id === taskId);
      if (task) {
        task.completed = true;
        task.status = 'completed';
        task.is_completed = true;
        task.pending_count = (task.pending_count || 0) + 1;
        if (res.record_id) {
          task.pending_records = [
            { id: res.record_id, created_at: new Date().toISOString() },
            ...(task.pending_records || []),
          ];
        }
      }

      // 先记下按钮位置：renderTasks 会把旧元素整个换掉，之后再取坐标只会得到 0
      const anchorRect = checkboxEl.getBoundingClientRect();

      // 重新渲染
      renderTasks();
      updateOverview();

      // 积分飞出动画
      if (pointsEarned > 0) {
        flyPoints(anchorRect, pointsEarned);
      }

      // 提示成功（写明本次得分，孩子才知道这次提交值多少；文案尽量短，移动端不换行）
      showToast(
        pointsEarned > 0 ? `已提交，+${pointsEarned} 分待审核` : '任务已提交，等待家长审核',
        'success'
      );

      // 更新导航栏积分
      if (totalPoints != null && window.auth) {
        auth.updateUser({ points: totalPoints });
        if (window.renderNav) renderNav({ container: '#nav-container' });
      }

      // 得分反馈（批次3）：金币胶囊弹跳 + 小狐狸开心
      celebrate();
    } catch (error) {
      // 恢复勾选框可点击
      checkboxEl.classList.remove('disabled');
      showToast(error.message || '完成任务失败', 'error');
    } finally {
      state.completingIds.delete(taskId);
    }
  }

  function confirmCancelSubmission(kind, recordId) {
    const key = `${kind}:${recordId}`;
    if (state.cancellingIds.has(key)) return;
    state.cancellingIds.add(key);
    showModal({
      title: '撤销待审核记录',
      content: '<p style="text-align:center;">确定撤销这次提交吗？撤销后可以重新提交。</p>',
      confirmText: '撤销',
      danger: true,
      onConfirm: () => cancelSubmission(kind, recordId, key),
      onCancel: () => state.cancellingIds.delete(key),
    });
  }

  async function cancelSubmission(kind, recordId, key) {
    try {
      await api.post(`/reviews/${kind}/${recordId}/cancel`, {});
      showToast('已撤销，可以重新提交', 'success');
      await loadTasks();
    } catch (error) {
      showToast(error.message || '撤销失败', 'error');
      if (error.status === 409) await loadTasks();
    } finally {
      state.cancellingIds.delete(key);
    }
  }

  /**
   * 积分飞出动画
   */
  function flyPoints(anchorRect, points) {
    const fly = document.createElement('div');
    fly.className = 'points-fly';
    fly.textContent = `+${points}`;
    fly.style.left = `${anchorRect.left + anchorRect.width / 2}px`;
    fly.style.top = `${anchorRect.top}px`;
    document.body.appendChild(fly);
    setTimeout(() => fly.remove(), 1000);
  }

  /* ============================================================
     更新概览
     ============================================================ */
  function updateOverview() {
    const { total, done, pending, earnable } = getTodayStats();
    el.overviewTotal.textContent = total;
    el.overviewDone.textContent = done;
    el.overviewPending.textContent = pending;
    el.overviewPoints.textContent = earnable;
    renderHero();
  }

  /**
   * 今日任务统计（概览与 hero 共用，避免两处各算一遍）
   * earnable：今天还能拿到的积分（已用掉的不算）
   */
  function getTodayStats() {
    const total = state.tasks.length;
    const done = state.tasks.filter((t) => (t.today_count || 0) >= (t.daily_limit || 3)).length;
    const pending = state.tasks.filter((t) => (t.pending_count || 0) > 0 && (t.today_count || 0) < (t.daily_limit || 3)).length;
    const earnable = state.tasks.reduce((sum, t) => {
      const remaining = Math.max(0, (t.daily_limit || 3) - (t.today_count || 0) - (t.pending_count || 0));
      return sum + remaining * (t.points || 0);
    }, 0);
    return { total, done, pending, earnable };
  }

  /* ============================================================
     今日闯关 hero（批次3，仅儿童端）
     ============================================================ */
  function heroEls() {
    const root = document.getElementById('tasksHero');
    if (!root) return null;
    return {
      root,
      ratio: document.getElementById('heroRatio'),
      remain: document.getElementById('heroRemain'),
      streak: document.getElementById('heroStreak'),
      barWrap: document.getElementById('heroBarWrap'),
      bar: document.getElementById('heroBar'),
      done: document.getElementById('heroDone'),
      pending: document.getElementById('heroPending'),
      points: document.getElementById('heroPoints'),
      pet: document.getElementById('heroPet'),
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

    const { total, done, pending, earnable } = getTodayStats();

    // 进度按「提交次数」算而不是按「完成的任务数」：
    // 每日 3 次的任务提交一次后如果按任务数算，进度条完全不动，孩子会以为没提交成功。
    const limitOf = (t) => t.daily_limit || 3;
    const subs = state.tasks.reduce((sum, t) => sum + Math.min((t.today_count || 0) + (t.pending_count || 0), limitOf(t)), 0);
    const subTotal = state.tasks.reduce((sum, t) => sum + limitOf(t), 0);
    const left = Math.max(0, subTotal - subs);
    const pct = subTotal === 0 ? 0 : Math.round((subs / subTotal) * 100);

    h.ratio.textContent = `${subs}/${subTotal} 次`;
    // 文案是固定模板 + 数字，不含用户输入，用 innerHTML 仅为保留 <b> 强调
    h.remain.innerHTML = total === 0
      ? '今天还没有任务'
      : left > 0
        ? `还差 <b>${left}</b> 次就全部完成`
        : '今日全部完成，太棒了！';
    h.bar.style.width = `${pct}%`;
    h.barWrap.setAttribute('aria-valuenow', String(pct));
    h.done.textContent = done;
    h.pending.textContent = pending;
    h.points.textContent = `+${earnable}`;

    // 本周已打卡天数：统计各任务 week 里有 approved 的星期（后端 week 只有 weekday，没有 date）
    const days = new Set();
    state.tasks.forEach((t) => (Array.isArray(t.week) ? t.week : []).forEach((d) => {
      if (d && d.approved > 0) days.add(d.date || d.weekday);
    }));
    if (days.size > 0) {
      h.streak.hidden = false;
      h.streak.textContent = `本周已打卡 ${days.size} 天`;
    } else {
      h.streak.hidden = true;
    }
  }

  /** 拉一次宠物信息用于 hero 右上角的小狐狸；失败静默，不影响任务主流程 */
  function loadHeroPet() {
    const h = heroEls();
    if (!h || state.isParent || !window.ui || typeof ui.loadHeroPet !== 'function') return;
    ui.loadHeroPet(h.pet);
  }

  /** 得分反馈：金币胶囊弹跳 + 小狐狸开心两下（共用 ui.celebrate） */
  function celebrate() {
    const h = heroEls();
    if (state.isParent || !window.ui || typeof ui.celebrate !== 'function') return;
    ui.celebrate(h ? h.pet : null);
  }

  /* ============================================================
     家长：新增/编辑任务弹窗
     ============================================================ */

  /**
   * 打开新增任务弹窗
   */
  function openAddTaskModal() {
    showTaskFormModal(null);
  }

  /**
   * 打开编辑任务弹窗
   */
  function openEditTaskModal(taskId) {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) {
      showToast('任务不存在', 'error');
      return;
    }
    showTaskFormModal(task);
  }

  /**
   * 显示任务表单弹窗（新增/编辑共用）
   * @param {Object|null} task - 编辑时传入任务对象，新增传 null
   */
  function showTaskFormModal(task) {
    const isEdit = !!task;
    const title = task?.title || '';
    const desc = task?.description || task?.desc || '';
    const points = task?.points || 10;
    const category = task?.category || 'study';
    const repeatType = task?.repeat_type || task?.repeatType || 'none';
    const dailyLimit = task?.daily_limit || 3;
    // 任务安排：仅编辑已有指定日期任务时才默认"指定日期"；新增默认"每天"
    const schedDate = task ? toDateStr(task.scheduled_date) : null;
    const scheduleMode = task && schedDate ? 'date' : 'daily';

    const formHtml = `
      <div class="task-form-group">
        <label class="task-form-label">任务标题<span class="required">*</span></label>
        <input type="text" class="input-field" id="formTitle" value="${esc(title)}"
               placeholder="请输入任务标题" maxlength="50">
      </div>
      <div class="task-form-group">
        <label class="task-form-label">任务描述</label>
        <textarea class="input-field" id="formDesc" rows="3" maxlength="200"
                  placeholder="任务详细说明（选填）" style="resize:vertical;min-height:80px;padding:10px 14px;">${esc(desc)}</textarea>
      </div>
      <div class="task-form-group">
        <label class="task-form-label">奖励积分</label>
        <input type="number" class="input-field" id="formPoints" value="${points}"
               min="0" max="100" step="5">
      </div>
      <div class="task-form-group">
        <label class="task-form-label">每日可完成次数</label>
        <input type="number" class="input-field" id="formDailyLimit" value="${dailyLimit}"
               min="1" max="20" step="1">
        <div style="font-size:12px;color:#999;margin-top:4px;">孩子每天最多完成此任务几次（每次审核通过都会发放积分）</div>
      </div>
      <div class="task-form-group">
        <label class="task-form-label">分类</label>
        <div class="category-chips" id="formCategoryChips">
          <span class="category-chip ${category === 'study' ? 'active' : ''}" data-value="study">📚 学习</span>
          <span class="category-chip ${category === 'life' ? 'active' : ''}" data-value="life">🏠 生活</span>
          <span class="category-chip ${category === 'exercise' ? 'active' : ''}" data-value="exercise">🏃 运动</span>
          <span class="category-chip ${category === 'other' ? 'active' : ''}" data-value="other">📌 其他</span>
        </div>
      </div>
      <div class="task-form-group">
        <label class="task-form-label">重复类型</label>
        <div class="repeat-select-group" id="formRepeatGroup">
          <div class="repeat-option ${repeatType === 'none' ? 'active' : ''}" data-value="none">单次</div>
          <div class="repeat-option ${repeatType === 'daily' ? 'active' : ''}" data-value="daily">每日</div>
          <div class="repeat-option ${repeatType === 'weekly' ? 'active' : ''}" data-value="weekly">每周</div>
        </div>
      </div>
      <div class="task-form-group">
        <label class="task-form-label">任务安排</label>
        <div class="repeat-select-group" id="formScheduleGroup" style="margin-bottom:8px;">
          <div class="repeat-option ${scheduleMode === 'daily' ? 'active' : ''}" data-value="daily">🔁 每天</div>
          <div class="repeat-option ${scheduleMode === 'date' ? 'active' : ''}" data-value="date">📅 指定日期</div>
        </div>
        <div id="formScheduleDateWrap" ${scheduleMode === 'date' ? '' : 'style="display:none;"'}>
          <input type="date" class="input-field" id="formScheduleDate" value="${schedDate || state.selectedDate || ''}">
          <div style="font-size:12px;color:#999;margin-top:4px;">指定日期任务只在所选日期出现，适合安排一次性的学习计划</div>
        </div>
      </div>
    `;

    showModal({
      title: isEdit ? '编辑任务' : '新增任务',
      content: formHtml,
      confirmText: isEdit ? '保存' : '创建',
      onConfirm: () => submitTaskForm(task),
    });

    // 绑定分类芯片选择
    setTimeout(() => {
      document.querySelectorAll('#formCategoryChips .category-chip').forEach((chip) => {
        chip.addEventListener('click', () => {
          document.querySelectorAll('#formCategoryChips .category-chip').forEach((c) => c.classList.remove('active'));
          chip.classList.add('active');
        });
      });

      // 绑定重复类型选择
      document.querySelectorAll('#formRepeatGroup .repeat-option').forEach((opt) => {
        opt.addEventListener('click', () => {
          document.querySelectorAll('#formRepeatGroup .repeat-option').forEach((o) => o.classList.remove('active'));
          opt.classList.add('active');
        });
      });

      // 绑定任务安排选择（每天/指定日期 → 切换日期输入显隐）
      document.querySelectorAll('#formScheduleGroup .repeat-option').forEach((opt) => {
        opt.addEventListener('click', () => {
          document.querySelectorAll('#formScheduleGroup .repeat-option').forEach((o) => o.classList.remove('active'));
          opt.classList.add('active');
          const wrap = document.getElementById('formScheduleDateWrap');
          if (wrap) wrap.style.display = opt.dataset.value === 'date' ? '' : 'none';
        });
      });
    }, 50);
  }

  /**
   * 提交任务表单
   */
  async function submitTaskForm(task) {
    const title = document.getElementById('formTitle').value.trim();
    const desc = document.getElementById('formDesc').value.trim();
    const points = parseInt(document.getElementById('formPoints').value, 10) || 0;
    const dailyLimit = parseInt(document.getElementById('formDailyLimit')?.value, 10) || 3;
    const categoryEl = document.querySelector('#formCategoryChips .category-chip.active');
    const repeatEl = document.querySelector('#formRepeatGroup .repeat-option.active');
    const scheduleEl = document.querySelector('#formScheduleGroup .repeat-option.active');
    const scheduleMode = scheduleEl ? scheduleEl.dataset.value : 'daily';
    const scheduleDateInput = document.getElementById('formScheduleDate');
    const scheduleDate = scheduleMode === 'date' ? (scheduleDateInput ? scheduleDateInput.value : '') : '';

    if (!title) {
      showToast('请输入任务标题', 'error');
      return;
    }

    // 校验：指定日期不能早于今天
    if (scheduleMode === 'date') {
      if (!scheduleDate) {
        showToast('请选择任务日期', 'error');
        return;
      }
      if (scheduleDate < helpers.getToday()) {
        showToast('不能安排在过去日期', 'error');
        return;
      }
    }

    const data = {
      title,
      description: desc || undefined,
      points,
      daily_limit: dailyLimit,
      category: categoryEl ? categoryEl.dataset.value : 'study',
      repeat_type: repeatEl ? repeatEl.dataset.value : 'none',
      scheduled_date: scheduleMode === 'date' ? scheduleDate : null,
    };

    const isEdit = !!task;
    showLoading(isEdit ? '保存中...' : '创建中...');

    try {
      if (isEdit) {
        // PUT /api/tasks/:id
        await api.put(`/tasks/${task.id}`, data);
        showToast('任务已更新', 'success');
      } else {
        // POST /api/tasks
        await api.post('/tasks', data);
        showToast('任务创建成功', 'success');
      }
      // 重新加载列表 + 刷新日历角标
      loadTasks();
      if (state.isParent) loadScheduledTasks();
    } catch (error) {
      showToast(error.message || '操作失败', 'error');
    } finally {
      hideLoading();
    }
  }

  /**
   * 确认删除任务
   */
  function confirmDeleteTask(taskId) {
    showModal({
      title: '删除任务',
      content: '<p style="text-align:center;">确定要删除这个任务吗？此操作不可撤销。</p>',
      confirmText: '删除',
      danger: true,
      onConfirm: () => deleteTask(taskId),
    });
  }

  /**
   * 删除任务
   */
  async function deleteTask(taskId) {
    showLoading('删除中...');
    try {
      // DELETE /api/tasks/:id
      await api.del(`/tasks/${taskId}`);
      showToast('任务已删除', 'success');
      loadTasks();
    } catch (error) {
      showToast(error.message || '删除失败', 'error');
    } finally {
      hideLoading();
    }
  }

  /* ============================================================
     Tab 切换
     ============================================================ */
  function switchTab(tab) {
    state.currentTab = tab;
    el.tabToday.classList.toggle('active', tab === 'today');
    el.tabAll.classList.toggle('active', tab === 'all');
    el.tabToday.setAttribute('aria-selected', String(tab === 'today'));
    el.tabAll.setAttribute('aria-selected', String(tab === 'all'));
    const listTitle = document.getElementById('tasksListTitle');
    if (listTitle) listTitle.textContent = tab === 'today' ? '今天的任务' : '所选日期的任务';
    if (el.tasksListHint) el.tasksListHint.textContent = state.isParent
      ? (tab === 'today' ? '管理今天的任务，可新增、编辑或删除。' : '选择日期查看和管理任务。')
      : (tab === 'today' ? '点“完成任务”提交，按住左侧手柄可拖动排序。' : '选择日期查看任务，按住左侧手柄可拖动排序。');

    // 日期筛选仅"全部"tab显示；日历仅家长"全部"tab显示
    el.dateFilter.classList.toggle('hidden', tab !== 'all');
    if (el.taskCalendar) {
      el.taskCalendar.classList.toggle('hidden', !(tab === 'all' && state.isParent));
    }

    loadTasks();
  }

  /* ============================================================
     初始化
     ============================================================ */
  function init() {
    // 登录校验
    if (!auth.requireAuth()) return;

    // 判断角色
    state.isParent = auth.isParent();

    // 渲染导航栏
    renderNav({ container: '#nav-container' });
    // 家长看到「任务管理」，孩子看到「任务清单」（同一 URL）
    if (window.roleCopy) roleCopy.applyRoleCopy('tasks');
    // 今日闯关 hero 右上角的小狐狸（仅儿童端，失败静默）
    loadHeroPet();

    // 家长显示操作区
    if (state.isParent) {
      el.parentActions.classList.remove('hidden');
      if (el.tasksListHint) el.tasksListHint.textContent = '管理今天的任务，可新增、编辑或删除。';
    }

    // 初始化日期筛选为今天
    el.dateFilterInput.value = helpers.getToday();
    state.filterDate = helpers.getToday();

    // 日历初始化（家长）：选中今天、显示当月、加载角标数据
    if (state.isParent && el.taskCalendar) {
      state.selectedDate = helpers.getToday();
      state.calendarMonth = helpers.getToday().slice(0, 7);
      loadScheduledTasks();
      // 翻月
      el.calPrev.addEventListener('click', () => {
        const [yy, mm] = state.calendarMonth.split('-').map(Number);
        const d = new Date(yy, mm - 2, 1);
        state.calendarMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        renderCalendar();
      });
      el.calNext.addEventListener('click', () => {
        const [yy, mm] = state.calendarMonth.split('-').map(Number);
        const d = new Date(yy, mm, 1);
        state.calendarMonth = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        renderCalendar();
      });
      // 点击日期
      el.calDays.addEventListener('click', (e) => {
        const dayEl = e.target.closest('.cal-day[data-date]');
        if (dayEl) selectCalendarDate(dayEl.dataset.date);
      });
    }

    // Tab 切换事件
    el.tabToday.addEventListener('click', () => switchTab('today'));
    el.tabAll.addEventListener('click', () => switchTab('all'));

    // 日期筛选事件
    el.dateFilterInput.addEventListener('change', () => {
      state.filterDate = el.dateFilterInput.value;
      loadTasks();
    });

    // 新增任务按钮
    if (el.addTaskBtn) {
      el.addTaskBtn.addEventListener('click', openAddTaskModal);
    }

    // 加载任务
    loadTasks();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

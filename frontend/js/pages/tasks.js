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

/* eslint-disable */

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
    selectedDate: null,      // 日历选中日期（YYYY-MM-DD）
    calendarMonth: null,     // 日历当前显示月份（YYYY-MM）
    scheduledTasks: [],      // 全部任务（家长：日历角标聚合用）
  };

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
    overviewPoints: document.getElementById('overviewPoints'),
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
      html += `<div class="${cls.join(' ')}" data-date="${dateStr}">${day}${badge ? `<span class="cal-badge">${badge}</span>` : ''}</div>`;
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
          <div class="skeleton skeleton-circle" style="width:28px;height:28px;border-radius:50%;"></div>
          <div class="task-content" style="flex:1;">
            <div class="skeleton skeleton-line" style="width:60%;"></div>
            <div class="skeleton skeleton-line" style="width:90%;height:12px;"></div>
          </div>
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
        ? '今日还没有任务，休息一下吧！'
        : '暂无任务记录';
      if (window.ui && ui.showEmpty) {
        ui.showEmpty(el.tasksList, msg);
      } else {
        el.tasksList.innerHTML = `<p class="text-light" style="text-align:center;padding:40px;">${msg}</p>`;
      }
      return;
    }

    const html = state.tasks.map((task) => renderTaskCard(task)).join('');
    el.tasksList.innerHTML = html;

    // 绑定事件
    bindTaskEvents();
  }

  /**
   * 渲染单个任务卡片
   */
  function renderTaskCard(task) {
    const todayCount = task.today_count || 0;
    const pendingCount = task.pending_count || 0;
    const dailyLimit = task.daily_limit || 3;
    // 完成判定：达到今日上限才算完成（划线）；部分完成显示进行中样式
    const isCompleted = todayCount > 0 && todayCount >= dailyLimit;
    const isPartial = todayCount > 0 && todayCount < dailyLimit;
    const isPending = pendingCount > 0;
    const taskId = task.id;
    const title = task.title || task.name || '未命名任务';
    const desc = task.description || task.desc || '';
    const points = task.points || 0;
    const category = task.category || 'other';
    const repeatType = task.repeat_type || task.repeatType || 'none';

    // 安排徽章：指定日期任务 / 每日任务
    const schedDate = toDateStr(task.scheduled_date);
    let scheduleBadge = '';
    if (schedDate) {
      const [sY, sM, sD] = schedDate.split('-').map(Number);
      scheduleBadge = `<span style="display:inline-block;margin-top:3px;padding:1px 8px;border-radius:8px;font-size:11px;background:#F3E5F5;color:#7B1FA2;">📅 ${sM}月${sD}日</span>`;
    } else {
      scheduleBadge = `<span style="display:inline-block;margin-top:3px;padding:1px 8px;border-radius:8px;font-size:11px;background:#E8F5E9;color:#2E7D32;">🔁 每日</span>`;
    }

    // 勾选框：家长不可操作；儿童待审核或达上限时禁用
    const checkboxDisabled = state.isParent || isPending || todayCount >= dailyLimit;
    const checkboxClass = `task-checkbox ${isCompleted ? 'checked' : ''} ${isPartial ? 'partial' : ''} ${checkboxDisabled ? 'disabled' : ''}`;

    // 家长操作按钮
    const actionsHtml = state.isParent ? `
      <div class="task-actions">
        <button class="task-action-btn edit-btn" data-task-id="${taskId}" title="编辑">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
            <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
          </svg>
        </button>
        <button class="task-action-btn delete-btn" data-task-id="${taskId}" title="删除">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="3 6 5 6 21 6"/>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
          </svg>
        </button>
      </div>
    ` : '';

    // 状态徽章：待审核 > 今日进度（含部分完成）> 无
    let statusBadge = '';
    if (isPending) {
      statusBadge = '<span class="task-status-badge" style="background:#FFF3CD;color:#8a6d3b;font-size:11px;padding:2px 8px;border-radius:8px;margin-left:8px;flex-shrink:0;">⏳ 待审核</span>';
    } else if (todayCount > 0) {
      statusBadge = `<span class="task-status-badge" style="background:#E8F7EE;color:#2E7D32;font-size:11px;padding:2px 8px;border-radius:8px;margin-left:8px;flex-shrink:0;">✓ 今日 ${todayCount}/${dailyLimit} 次</span>`;
    }

    return `
      <div class="task-card ${isCompleted ? 'completed' : ''}" data-task-id="${taskId}">
        <div class="${checkboxClass}" data-task-id="${taskId}"></div>
        <div class="task-content">
          <div style="display:flex;align-items:center;">
            <div class="task-title">${esc(title)}</div>
            ${statusBadge}
          </div>
          <div class="task-points-info" style="font-size:13px;color:#FF8A65;margin-top:3px;font-weight:600;">⭐ 每次 +${points} 积分 · 每日上限 ${dailyLimit} 次</div>
          ${scheduleBadge}
          ${desc ? `<div class="task-desc" style="font-size:12px;color:#999;margin-top:2px;">${esc(desc)}</div>` : ''}
        </div>
        ${actionsHtml}
      </div>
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
      }

      // 重新渲染
      renderTasks();
      updateOverview();

      // 积分飞出动画
      if (pointsEarned > 0) {
        flyPoints(checkboxEl, pointsEarned);
      }

      // 提示成功
      showToast(pointsEarned > 0 ? `完成！获得 ${pointsEarned} 积分` : '任务已完成！', 'success');

      // 更新导航栏积分
      if (totalPoints != null && window.auth) {
        auth.updateUser({ points: totalPoints });
        if (window.renderNav) renderNav({ container: '#nav-container' });
      }
    } catch (error) {
      // 恢复勾选框可点击
      checkboxEl.classList.remove('disabled');
      showToast(error.message || '完成任务失败', 'error');
    } finally {
      state.completingIds.delete(taskId);
    }
  }

  /**
   * 积分飞出动画
   */
  function flyPoints(anchorEl, points) {
    const rect = anchorEl.getBoundingClientRect();
    const fly = document.createElement('div');
    fly.className = 'points-fly';
    fly.textContent = `+${points}`;
    fly.style.left = `${rect.left + rect.width / 2}px`;
    fly.style.top = `${rect.top}px`;
    document.body.appendChild(fly);
    setTimeout(() => fly.remove(), 1000);
  }

  /* ============================================================
     更新概览
     ============================================================ */
  function updateOverview() {
    const total = state.tasks.length;
    const done = state.tasks.filter((t) => t.completed || t.status === 'completed' || t.is_completed).length;
    const pendingPoints = state.tasks
      .filter((t) => !(t.completed || t.status === 'completed' || t.is_completed))
      .reduce((sum, t) => sum + (t.points || 0), 0);

    el.overviewTotal.textContent = total;
    el.overviewDone.textContent = done;
    el.overviewPoints.textContent = pendingPoints;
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

    // 家长显示操作区
    if (state.isParent) {
      el.parentActions.classList.remove('hidden');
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

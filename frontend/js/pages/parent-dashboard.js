/**
 * 家长总览页 parent-dashboard.js
 * 米奇学习大闯关
 *
 * 功能：
 * - 加载儿童列表，切换儿童查看数据
 * - 加载每日/每周报告，渲染数据卡片和图表
 * - 渲染错题统计柱状图、薄弱知识点排行
 * - 习惯打卡连续天数显示
 * - 宠物成长情况（小卡片显示等级和经验）
 * - 系统设置保存（每日学习时长上限、每日目标）
 * - 导出学习报告
 * - 模式切换（切换到儿童模式）
 */


(function () {
  'use strict';

  // ---------- 全局状态 ----------
  /** 儿童列表 */
  let children = [];
  /** 当前选中的儿童 ID */
  let currentChildId = null;
  /** 每日报告数据 */
  let dailyReport = null;
  /** 每周报告数据 */
  let weeklyReport = null;
  /** 当前孩子的每日学习时长上限（分钟），来自 GET /reports/settings；未设置为 null */
  let studyTimeLimit = null;

  /** 科目中文名 + 颜色（按 subjects.id 索引；名称初始化时以 GET /api/subjects 为准） */
  const SUBJECT_MAP = {
    1: { name: '数学', color: 'var(--color-primary-blue)' },
    2: { name: '语文', color: 'var(--color-accent-red)' },
    3: { name: '英语', color: 'var(--color-purple)' },
    4: { name: '科学', color: 'var(--color-primary-green)' },
    5: { name: '思维训练', color: 'var(--color-accent-orange)' },
  };

  /** 旧接口按科目代码返回时的兼容键（math/chinese/...） */
  const SUBJECT_CODE_TO_ID = { math: 1, chinese: 2, english: 3, science: 4, thinking: 5 };

  /** 取科目展示信息：key 可以是数字 id、字符串 id 或旧代码 */
  function subjectInfo(key) {
    const id = SUBJECT_CODE_TO_ID[key] || Number(key);
    return SUBJECT_MAP[id] || { name: String(key || '未分类'), color: '#78909C' };
  }

  /** 用服务端科目表刷新名称（失败时沿用本地兜底，已与库内短名一致） */
  function refreshSubjects() {
    if (!window.subjectCatalog) return;
    subjectCatalog.load().then((list) => {
      list.forEach((s) => {
        if (SUBJECT_MAP[s.id]) SUBJECT_MAP[s.id].name = s.name;
        else SUBJECT_MAP[s.id] = { name: s.name, color: '#78909C' };
      });
      // 图表可能比接口先渲染完：拿到名称后重画一次
      if (weeklyReport || dailyReport) renderSubjectChart();
    }).catch(() => {});
  }

  // ---------- DOM ----------
  const $ = (sel) => document.querySelector(sel);

  // ---------- 初始化 ----------
  document.addEventListener('DOMContentLoaded', init);

  function init() {
    if (!auth.requireAuth()) return;
    // 角色校验：家长页仅家长可访问
    const user = auth.getUser();
    if (user && user.role !== 'parent') {
      // 儿童身份访问家长页：若有家长会话备份则恢复（刚切换过儿童模式），否则跳儿童首页
      if (window.auth && auth.hasParentSession && auth.hasParentSession()) {
        auth.restoreParentSession();
      } else {
        window.location.href = 'daily-practice.html';
        return;
      }
    }
    renderNav();
    bindEvents();
    refreshSubjects();
    loadChildren();
    loadPending();
  }

  // ---------- 待审核事项（复用 GET /api/reviews?status=pending，不新增接口） ----------
  async function loadPending() {
    const box = document.getElementById('pendingList');
    if (!box) return;
    try {
      const res = await api.get('/reviews', { status: 'pending' });
      const data = res?.data || res || {};
      const list = Array.isArray(data.reviews) ? data.reviews : [];
      const pending = list.filter((r) => r.status === 'pending');
      box.setAttribute('aria-busy', 'false');

      if (pending.length === 0) {
        box.innerHTML = '<p class="pending-empty pending-empty-ok">🎉 太棒了，目前没有待审核事项</p>';
        return;
      }

      const shown = pending.slice(0, 3);
      const rows = shown.map((r) => {
        const kindName = r.kind === 'habit' ? '习惯打卡' : '任务';
        const name = escapeHtml(r.name || '未命名');
        const who = escapeHtml(r.child_name || '孩子');
        const time = typeof formatTime === 'function' ? formatTime(r.created_at) : '';
        return `<li class="pending-item">
          <span class="pending-item-main">${who} · ${kindName}「${name}」</span>
          <span class="pending-item-meta">+${Number(r.points) || 0} 分${time ? ` · ${time}` : ''}</span>
        </li>`;
      }).join('');
      const rest = pending.length - shown.length;
      box.innerHTML = `
        <p class="pending-count">共 <strong>${pending.length}</strong> 条待审核</p>
        <ul class="pending-items">${rows}</ul>
        ${rest > 0 ? `<p class="pending-more">还有 ${rest} 条，去审核中心一并处理</p>` : ''}`;
    } catch (e) {
      // 待审核拉不到不影响总览其他区块，给一个就地重试入口即可
      box.setAttribute('aria-busy', 'false');
      box.innerHTML = '<p class="pending-empty">待审核事项加载失败，<button type="button" class="pending-retry" id="pendingRetry">重试</button></p>';
      const retry = document.getElementById('pendingRetry');
      if (retry) retry.addEventListener('click', loadPending);
    }
  }

  // ---------- 事件绑定 ----------
  function bindEvents() {
    $('#btnSaveSettings').addEventListener('click', saveSettings);
    $('#btnExportReport').addEventListener('click', exportReport);
    $('#btnSwitchMode').addEventListener('click', switchToChildMode);
    const btnAudit = document.getElementById('btnAuditLogs');
    if (btnAudit) btnAudit.addEventListener('click', showAuditLogsModal);
    const btnBind = document.getElementById('btnBindChild');
    if (btnBind) btnBind.addEventListener('click', showBindChildModal);
    $('#currentChildBtn').addEventListener('click', showChildSwitchModal);
  }

  // ---------- 加载儿童列表 ----------
  async function loadChildren() {
    try {
      showLoading('加载儿童列表...');
      const res = await api.get('/auth/children');
      children = Array.isArray(res) ? res : (res.list || res.data || res.children || []);

      if (!children.length) {
        showEmpty('#currentChildBtn', '暂无儿童账号');
        hideLoading();
        return;
      }

      // 默认选中第一个
      currentChildId = children[0].id;
      renderChildCards();
      hideLoading();

      // 加载该儿童的所有数据
      loadAllData();
    } catch (error) {
      hideLoading();
      console.error('加载儿童列表失败:', error);
      showError('#currentChildBtn', error.message || '加载儿童列表失败', loadChildren);
    }
  }

  // ---------- 操作记录弹窗 ----------
  const AUDIT_ACTION_META = {
    create: { label: '新增', color: 'var(--color-primary-green)', bg: 'var(--color-bg-green)', icon: '➕' },
    update: { label: '修改', color: 'var(--color-primary-blue)', bg: 'var(--color-bg-blue)', icon: '✏️' },
    delete: { label: '删除', color: 'var(--color-accent-red)', bg: 'var(--color-surface-muted)', icon: '🗑️' },
    approve: { label: '审核通过', color: 'var(--color-primary-green)', bg: 'var(--color-bg-green)', icon: '✅' },
    reject: { label: '审核拒绝', color: 'var(--color-accent-red)', bg: 'var(--color-surface-muted)', icon: '❌' },
    revert: { label: '撤销审核', color: 'var(--color-accent-orange)', bg: 'var(--color-page)', icon: '↩️' },
  };
  const AUDIT_TARGET_META = {
    task: '任务',
    habit: '习惯',
    review_task: '任务审核',
    review_habit: '习惯审核',
  };

  async function showAuditLogsModal() {
    try {
      const res = await api.get('/audit-logs', { limit: 100 });
      const logs = (res && (res.logs || res.data?.logs)) || [];
      if (!logs.length) {
        if (window.ui && ui.showModal) {
          ui.showModal({ title: '📋 操作记录', content: '<div class="empty-state"><p class="empty-state-text">暂无操作记录</p></div>', confirmText: '关闭', showCancel: false });
        }
        return;
      }
      const rowsHtml = logs.map((l) => {
        const a = AUDIT_ACTION_META[l.action] || { label: l.action, color: '#555', bg: '#F5F5F5', icon: '•' };
        const t = AUDIT_TARGET_META[l.target_type] || l.target_type;
        const time = new Date(l.created_at);
        const timeStr = `${String(time.getMonth() + 1).padStart(2, '0')}-${String(time.getDate()).padStart(2, '0')} ${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`;
        return `
          <div class="audit-row">
            <span aria-hidden="true">${a.icon}</span>
            <div class="audit-detail">
              <div>${escapeHtml(l.detail || '')}</div>
              <div class="audit-meta">
                <span class="ui-status">${a.label}</span>
                <span>${escapeHtml(t)}</span>
                <span>${escapeHtml(l.actor_name || '')}</span>
              </div>
            </div>
            <span class="audit-time">${timeStr}</span>
          </div>`;
      }).join('');
      if (window.ui && ui.showModal) {
        ui.showModal({
          title: '📋 操作记录',
          content: `<div class="audit-list">${rowsHtml}</div>`,
          confirmText: '关闭',
          showCancel: false,
        });
      }
    } catch (e) {
      if (window.ui && ui.showToast) ui.showToast(e.message || '加载操作记录失败', 'error');
    }
  }

  // ---------- 渲染当前孩子切换按钮（点击弹出孩子列表弹窗） ----------
  function renderChildCards() {
    const current = children.find((c) => String(c.id) === String(currentChildId)) || children[0];
    if (!current) {
      $('#currentChildBtn').innerHTML = '暂无孩子';
      return;
    }
    const name = current.nickname || current.username || '儿童';
    const initial = name.charAt(0).toUpperCase();
    const gradeText = current.grade_level ? `${current.grade_level}年级` : '未设年级';
    $('#currentChildBtn').innerHTML = `
      <span class="child-current">
        <span class="child-avatar" aria-hidden="true">${escapeHtml(initial)}</span>
        <span class="child-current-name">${escapeHtml(name)}</span>
        <span class="child-current-grade">${gradeText}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>
      </span>`;
  }

  // 孩子切换弹窗（列表选择 + 每个孩子的编辑入口）
  function showChildSwitchModal() {
    if (!children.length) return;
    const listHtml = children.map((c) => {
      const name = c.nickname || c.username || '儿童';
      const initial = name.charAt(0).toUpperCase();
      const active = String(c.id) === String(currentChildId);
      const gradeText = c.grade_level ? `${c.grade_level}年级` : '未设年级';
      return `
        <div class="child-option-row${active ? ' active' : ''}">
          <button type="button" data-switch-id="${c.id}" class="child-switch-btn">
            <span class="child-avatar" aria-hidden="true">${escapeHtml(initial)}</span>
            <span class="child-option-meta">${escapeHtml(name)}<small>${gradeText}${active ? ' · 当前孩子' : ''}</small></span>
          </button>
          <button type="button" data-edit-id="${c.id}" class="icon-button" title="管理（设置年级）" aria-label="管理 ${escapeHtml(name)}">✏️</button>
        </div>`;
    }).join('');
    if (window.ui && ui.showModal) {
      ui.showModal({
        title: '👦 切换孩子',
        content: `<div>${listHtml}</div>`,
        confirmText: '关闭',
        showCancel: false,
      });
    }
    // 绑定切换
    document.querySelectorAll('[data-switch-id]').forEach((row) => {
      row.addEventListener('click', (e) => {
        if (e.target.closest('[data-edit-id]')) return; // 编辑按钮不切换
        currentChildId = row.dataset.switchId;
        studyTimeLimit = null; // 先清掉上一个孩子的上限，等 fillSettings 拉新值
        if (window.ui && ui.closeModal) ui.closeModal();
        renderChildCards();
        loadAllData();
      });
    });
    // 绑定编辑
    document.querySelectorAll('[data-edit-id]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = parseInt(btn.dataset.editId, 10);
        const child = children.find((c) => c.id === id);
        if (child) {
          if (window.ui && ui.closeModal) ui.closeModal();
          showChildManageModal(child);
        }
      });
    });
  }

  // ---------- 儿童管理弹窗（设置年级/昵称） ----------
  function showChildManageModal(child) {
    const gradeOptions = [1, 2, 3, 4, 5, 6].map((g) =>
      `<option value="${g}" ${child.grade_level === g ? 'selected' : ''}>${g}年级</option>`
    ).join('');
    const formHtml = `
      <div class="modal-stack">
        <div class="modal-field">
          <label for="childName">昵称</label>
          <input type="text" class="input-field" id="childName" value="${escapeHtml(child.nickname || '')}" maxlength="50" placeholder="孩子昵称">
        </div>
        <div class="modal-field">
          <label for="childGrade">年级</label>
          <select class="input-field" id="childGrade">
            <option value="">未设置</option>
            ${gradeOptions}
          </select>
          <span class="field-hint">每日一练按年级出题</span>
        </div>
        <div class="bind-code-box">
          <span class="field-label">绑定码</span>
          <p class="field-hint">其他家长可凭此码绑定孩子</p>
          <div class="bind-code-row">
            <span id="childBindCodeDisplay" class="bind-code">${escapeHtml(child.bind_code || '——')}</span>
            <button type="button" class="btn-secondary" id="btnResetBindCode">重新生成</button>
          </div>
        </div>
        <div class="child-danger-zone">
          <button type="button" class="btn-danger" id="btnDeleteChild">删除孩子账号</button>
          <p class="field-hint">将同时删除该孩子的全部学习记录、积分和宠物数据，且不可恢复。</p>
        </div>
      </div>`;
    if (window.ui && ui.showModal) {
      ui.showModal({
        title: `✏️ 管理「${escapeHtml(child.nickname || child.username || '儿童')}」`,
        content: formHtml,
        confirmText: '保存',
        onConfirm: async () => {
          const nickname = document.getElementById('childName').value.trim();
          const gradeVal = document.getElementById('childGrade').value;
          const payload = {};
          if (nickname) payload.nickname = nickname;
          if (gradeVal !== '') payload.grade_level = parseInt(gradeVal, 10);
          else payload.grade_level = null;
          try {
            await api.put(`/auth/children/${child.id}`, payload);
            if (window.ui && ui.showToast) ui.showToast('已保存', 'success');
            loadChildren();
          } catch (e) {
            if (window.ui && ui.showToast) ui.showToast('保存失败: ' + (e.message || ''), 'error');
          }
        },
      });
      // 绑定码重新生成
      const resetBtn = document.getElementById('btnResetBindCode');
      if (resetBtn) {
        resetBtn.addEventListener('click', async () => {
          try {
            const res = await api.post(`/auth/children/${child.id}/reset-bind-code`);
            const newCode = (res && res.bind_code) || '';
            const display = document.getElementById('childBindCodeDisplay');
            if (display && newCode) display.textContent = newCode;
            if (window.ui && ui.showToast) ui.showToast('绑定码已重新生成', 'success');
          } catch (e) {
            if (window.ui && ui.showToast) ui.showToast('重置失败: ' + (e.message || ''), 'error');
          }
        });
      }
      // 删除孩子账号（二次确认）
      const deleteBtn = document.getElementById('btnDeleteChild');
      if (deleteBtn) {
        deleteBtn.addEventListener('click', () => {
          if (window.ui && ui.closeModal) ui.closeModal();
          const childName = escapeHtml(child.nickname || child.username || '儿童');
          if (!window.ui || !ui.showModal) return;
          ui.showModal({
            title: '删除孩子账号',
            content: `<p style="text-align:center;color:var(--color-accent-red);">确定删除「${childName}」吗？<br>该孩子的全部学习记录、积分和宠物数据将一并删除，且不可恢复。</p>`,
            confirmText: '确认删除',
            danger: true,
            onConfirm: async () => {
              try {
                await api.del(`/auth/children/${child.id}`);
                if (window.ui && ui.showToast) ui.showToast('孩子账号已删除', 'success');
                if (String(currentChildId) === String(child.id)) currentChildId = null;
                loadChildren();
              } catch (e) {
                if (window.ui && ui.showToast) ui.showToast('删除失败: ' + (e.message || ''), 'error');
              }
            },
          });
        });
      }
    }
  }

  // ---------- 绑定已有孩子弹窗 ----------
  function showBindChildModal() {
    const formHtml = `
      <div class="modal-stack">
        <div class="modal-field">
          <label for="bindChildUsername">孩子用户名 <span aria-hidden="true">*</span></label>
          <input type="text" class="input-field" id="bindChildUsername" maxlength="50" placeholder="孩子注册时用的用户名" autocomplete="off" required>
        </div>
        <div class="modal-field">
          <label for="bindChildCode">绑定码 <span aria-hidden="true">*</span></label>
          <input type="text" class="input-field bind-code-input" id="bindChildCode" maxlength="6" placeholder="6位绑定码（问孩子要）" autocomplete="off" required>
          <span class="field-hint">绑定码在孩子端「宠物页 → 我的绑定码」可查看</span>
        </div>
      </div>`;
    if (window.ui && ui.showModal) {
      ui.showModal({
        title: '＋ 绑定已有孩子',
        content: formHtml,
        confirmText: '绑定',
        onConfirm: async () => {
          const username = document.getElementById('bindChildUsername').value.trim();
          const bindCode = document.getElementById('bindChildCode').value.trim();
          if (!username || !bindCode) {
            if (window.ui && ui.showToast) ui.showToast('请填写用户名和绑定码', 'error');
            return;
          }
          try {
            await api.post('/auth/bind', { username, bind_code: bindCode });
            if (window.ui && ui.showToast) ui.showToast('绑定成功！', 'success');
            loadChildren();
          } catch (e) {
            if (window.ui && ui.showToast) ui.showToast('绑定失败: ' + (e.message || ''), 'error');
          }
        },
      });
    }
  }

  // ---------- 加载所有数据 ----------
  function loadAllData() {
    loadDailyReport();
    loadWeeklyReport();
  }

  // ---------- 每日报告 ----------
  async function loadDailyReport() {
    try {
      const res = await api.get('/reports/daily', {
        date: getToday(),
        child_id: currentChildId,
      });
      dailyReport = res.report || res.data || res;
      $('#dailyReportDate').textContent = `数据日期：${getToday()}`;
      $('#dailyReportStatus').textContent = '已更新';
      $('#statsGrid').setAttribute('aria-busy', 'false');
      renderStatsCards();
      fillSettings();
    } catch (error) {
      console.error('加载每日报告失败:', error);
      $('#dailyReportStatus').textContent = '加载失败';
      $('#statsGrid').setAttribute('aria-busy', 'false');
      showError('#statsGrid', error.message || '今日学习数据加载失败', loadDailyReport);
    }
  }

  // ---------- 每周报告 ----------
  async function loadWeeklyReport() {
    try {
      const res = await api.get('/reports/weekly', { child_id: currentChildId });
      weeklyReport = res.report || res.data || res;
      $('#habitStatus').textContent = '已更新';
      renderWeeklyChart();
      // 错题/薄弱/习惯/宠物数据来自 weekly 接口，加载完成后统一渲染
      renderPointsBreakdown();
      renderSubjectChart();
      renderWeakList();
      renderHabitInfo();
      renderPetGrowth();
    } catch (error) {
      console.error('加载每周报告失败:', error);
      $('#habitStatus').textContent = '加载失败';
      showError('#weeklyChart', error.message || '每周数据加载失败', loadWeeklyReport);
      showError('#habitInfo', '近7日习惯数据加载失败', loadWeeklyReport);
    }
  }

  // ---------- 渲染数据卡片 ----------
  function renderStatsCards() {
    const r = dailyReport || {};
    const studyTime = r.study_time ?? r.study_minutes ?? r.duration ?? 0;
    const questionCount = r.question_count ?? r.total_questions ?? r.questions_answered ?? 0;
    const correctRate = r.correct_rate ?? r.accuracy ?? 0;
    const points = r.points_earned ?? r.points ?? 0;
    const totalPoints = r.total_points ?? points; // 剩余总积分
    // 今日积分来源明细（任务/习惯等）
    const bySource = r.points_by_source || {};
    const taskPts = bySource.task || 0;
    const habitPts = bySource.habit || 0;
    const otherPts = points - taskPts - habitPts;
    const detailParts = [];
    if (taskPts) detailParts.push(`任务${taskPts}`);
    if (habitPts) detailParts.push(`习惯${habitPts}`);
    if (otherPts) detailParts.push(`其他${otherPts}`);

    const studyLimitDetail = studyTimeLimit
      ? `<div class="stat-detail">每日上限 ${studyTimeLimit} 分钟${Number(studyTime) > studyTimeLimit ? ' · 已超上限' : ''}</div>`
      : '';
    const cards = [
      { icon: '⏱️', value: studyTime, unit: '分钟', label: '今日学习时长', color: 'blue', detail: studyLimitDetail },
      { icon: '✏️', value: questionCount, unit: '题', label: '今日答题数', color: 'green' },
      { icon: '✅', value: correctRate, unit: '%', label: '正确率', color: 'orange' },
      {
        icon: '⭐',
        value: totalPoints,
        unit: '分',
        label: '剩余积分',
        color: 'purple',
        clickable: true, // 可点击查看积分增减明细
        detail: detailParts.length
          ? `<div class="stat-detail">今日获得 ${points} 分（${detailParts.join(' · ')}）</div>`
          : '<div class="stat-detail">今日获得 0 分</div>',
      },
    ];

    $('#statsGrid').innerHTML = cards.map((c) => {
      const tag = c.clickable ? 'a' : 'div';
      const linkAttrs = c.clickable ? ' href="points.html"' : '';
      return `<${tag} class="stat-card ${c.color}"${linkAttrs}>
        <div class="stat-icon">${c.icon}</div>
        <div class="stat-value">${c.value}<span class="stat-unit">${c.unit}</span></div>
        <div class="stat-label">${c.label}</div>
        ${c.detail || ''}
        ${c.clickable ? '<span class="sr-only">，查看积分明细</span>' : ''}
      </${tag}>`;
    }).join('');
  }

  // ---------- 渲染本周积分来源 ----------
  function renderPointsBreakdown() {
    const r = weeklyReport || {};
    const ps = r.points_summary || {};
    const bySource = ps.by_source || {};
    const total = ps.total ?? 0;
    const container = $('#pointsBreakdown');
    if (!container) return;
    const SOURCE_LABELS = {
      task: { label: '任务', icon: '📋' },
      habit: { label: '习惯', icon: '🔥' },
      answer: { label: '答题', icon: '✏️' },
      shop: { label: '商城消费', icon: '🛍️' },
      reward: { label: '奖励', icon: '🎁' },
      food: { label: '宠物食物', icon: '🍖' },
      other: { label: '其他', icon: '⭐' },
    };
    const items = Object.entries(SOURCE_LABELS).filter(([k]) => bySource[k]);
    if (!items.length) {
      container.innerHTML = '<p class="breakdown-empty">本周暂无积分记录</p>';
      return;
    }
    container.innerHTML = `
      <div class="points-breakdown-title">本周积分来源 <span>共 ${total} 分</span></div>
      <div class="points-breakdown-items">
        ${items.map(([k, v]) => `<span class="points-source">${v.icon} ${v.label} <strong>${bySource[k]}</strong></span>`).join('')}
      </div>`;
  }

  // ---------- 渲染每周柱状图（批次3：div 柱 → SVG） ----------
  // 坐标轴、网格、日均线、今日高亮与悬停数值都在这里生成；颜色走 .trend-* class，主题可覆盖。
  // 日均线只是统计参考；家长设了「每日学习时长上限」时再画一条虚线上限线，方便看出哪几天超了。
  function renderWeeklyChart() {
    const r = weeklyReport || {};
    // 兼容多种返回结构：{daily: [...]} 或 {days: [...]} 或 {weekly: [...]} 或 {daily_reports: [...]} 或数组
    const days = r.daily || r.days || r.weekly || r.daily_reports || (Array.isArray(r) ? r : []);
    const container = $('#weeklyChart');
    if (!container) return;

    if (!days.length) {
      showEmpty(container, '暂无每周数据');
      return;
    }

    const values = days.map((d) => Number(d.study_time ?? d.study_minutes ?? d.count ?? d.value ?? 0) || 0);
    const maxVal = Math.max(...values, 1);
    // 纵轴上限取整到 10 的倍数并留一格余量，刻度才是整数；设了学习时长上限时保证上限线也在图内
    const yMax = Math.max(10, Math.ceil((Math.max(maxVal * 1.15, (studyTimeLimit || 0) * 1.1)) / 10) * 10);
    const tickStep = yMax <= 20 ? 5 : 10;
    const avg = Math.round(values.reduce((sum, v) => sum + v, 0) / values.length);

    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    let todayIndex = days.findIndex((d) => String(d.date || d.day || d.report_date || '').slice(0, 10) === todayStr);
    // 后端没给日期时按「最后一根是今天」处理（周报按日期升序返回）
    if (todayIndex < 0) todayIndex = days.length - 1;

    const W = 720;
    const H = 240;
    const padL = 40;
    const padR = 14;
    const padT = 20;
    const padB = 30;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;
    const y = (v) => padT + plotH - (v / yMax) * plotH;
    const colW = plotW / days.length;
    const barW = Math.min(40, colW * 0.5);

    const labelOf = (d, i) => {
      const date = d.date || d.day || d.report_date || '';
      return date ? formatDateChinese(date) : (d.label || `第 ${i + 1} 天`);
    };

    let svg = '';
    for (let v = 0; v <= yMax; v += tickStep) {
      svg += `<line class="trend-grid" x1="${padL}" x2="${W - padR}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/>`;
      svg += `<text class="trend-tick" x="${padL - 8}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${v}</text>`;
    }
    svg += `<text class="trend-tick" x="${padL - 8}" y="${padT - 8}" text-anchor="end">分钟</text>`;

    days.forEach((d, i) => {
      const val = values[i];
      const cx = padL + colW * i + colW / 2;
      const isToday = i === todayIndex;
      const barH = Math.max(2, (val / yMax) * plotH);
      svg += `<rect class="trend-bar${isToday ? ' is-today' : ''}" data-index="${i}" x="${(cx - barW / 2).toFixed(1)}" y="${y(val).toFixed(1)}" width="${barW.toFixed(1)}" height="${barH.toFixed(1)}" rx="5"/>`;
      if (val > 0) {
        svg += `<text class="trend-value${isToday ? ' is-today' : ''}" x="${cx.toFixed(1)}" y="${(y(val) - 8).toFixed(1)}" text-anchor="middle">${val}</text>`;
      }
      svg += `<text class="trend-label${isToday ? ' is-today' : ''}" x="${cx.toFixed(1)}" y="${H - 10}" text-anchor="middle">${escapeHtml(labelOf(d, i))}</text>`;
    });

    svg += `<line class="trend-avg" x1="${padL}" x2="${W - padR}" y1="${y(avg).toFixed(1)}" y2="${y(avg).toFixed(1)}"/>`;
    // 家长设了每日学习时长上限：画一条上限参考线（虚线），方便看出哪几天超了
    if (studyTimeLimit) {
      const ly = y(studyTimeLimit).toFixed(1);
      svg += `<line class="trend-limit" x1="${padL}" x2="${W - padR}" y1="${ly}" y2="${ly}"/>`;
      svg += `<text class="trend-limit-label" x="${W - padR}" y="${(Number(ly) - 5).toFixed(1)}" text-anchor="end">上限 ${studyTimeLimit}</text>`;
    }
    svg += `<line class="trend-axis" x1="${padL}" x2="${W - padR}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}"/>`;

    const legend = `
      <div class="trend-legend">
        <span><i class="trend-swatch-bar"></i>学习时长</span>
        <span><i class="trend-swatch-today"></i>今天</span>
        <span><i class="trend-swatch-avg"></i>日均 ${avg} 分钟</span>
        ${studyTimeLimit ? `<span><i class="trend-swatch-limit"></i>上限 ${studyTimeLimit} 分钟</span>` : ''}
      </div>`;

    container.innerHTML = `${legend}<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="本周每日学习时长柱状图">${svg}</svg><div class="trend-tip"></div>`;

    // 悬停数值：柱顶已有数值，提示只补充「高于 / 低于日均」
    const tip = container.querySelector('.trend-tip');
    container.querySelectorAll('.trend-bar').forEach((rect) => {
      rect.addEventListener('mouseenter', () => {
        const i = Number(rect.dataset.index);
        tip.textContent = `${labelOf(days[i], i)}　${values[i]} 分钟　${values[i] >= avg ? '高于日均' : '低于日均'}`;
        const box = rect.getBoundingClientRect();
        const host = container.getBoundingClientRect();
        tip.style.left = `${box.left - host.left + box.width / 2}px`;
        tip.style.top = `${box.top - host.top - 6}px`;
        tip.classList.add('show');
      });
      rect.addEventListener('mouseleave', () => tip.classList.remove('show'));
    });
  }

  // ---------- 渲染科目错题统计 ----------
  function renderSubjectChart() {
    const r = weeklyReport || dailyReport || {};
    // 兼容：{subjects: {...}} 对象 或 wrong_question_stats 数组（后端 weekly 返回）
    const subjectsObj = r.subjects || r.wrong_by_subject || r.wrong_questions_by_subject || {};
    const statsArr = r.wrong_question_stats || r.wrong_subject_stats || [];
    const container = $('#subjectChart');

    let entries = Object.entries(subjectsObj);
    if (!entries.length && statsArr.length) {
      // 报告接口返回 [{ subject_id, subject_name, wrong_count }]：用 id 作 key 才能命中颜色与接口名
      entries = statsArr.map((s) => [String(s.subject_id ?? s.subject_name ?? ''), s.wrong_count || 0]);
    }
    if (!entries.length) {
      showEmpty(container, '暂无错题数据');
      return;
    }

    const maxVal = Math.max(...entries.map(([, v]) => v), 1);

    container.innerHTML = entries.map(([key, val]) => {
      const info = subjectInfo(key);
      const pct = (val / maxVal) * 100;
      return `
        <div class="subject-bar-row">
          <div class="subject-bar-header">
            <span>${escapeHtml(info.name)}</span>
            <span style="color:${info.color};">${val} 道</span>
          </div>
          <div class="subject-bar-track">
            <div class="subject-bar-fill" style="width:${pct}%;--bar-color:${info.color};">${val}</div>
          </div>
        </div>
      `;
    }).join('');
  }

  // ---------- 渲染薄弱知识点排行 ----------
  function renderWeakList() {
    const r = weeklyReport || dailyReport || {};
    const weakPoints = r.weak_topics || r.weak_points || r.weak_knowledge || [];
    const container = $('#weakList');

    if (!weakPoints.length) {
      showEmpty(container, '暂无薄弱知识点数据');
      return;
    }

    // 按错误率排序，取前 5
    const sorted = [...weakPoints].sort((a, b) => {
      const ra = a.error_rate ?? a.wrong_rate ?? 0;
      const rb = b.error_rate ?? b.wrong_rate ?? 0;
      return rb - ra;
    }).slice(0, 5);

    container.innerHTML = sorted.map((w, i) => {
      const name = w.name || w.knowledge_point || w.topic || w.topic_name || '未知';
      const rate = w.error_rate ?? w.wrong_rate ?? 0;
      const rank = i + 1;
      return `
        <div class="weak-item">
          <div class="weak-item-header">
            <span><span class="weak-rank rank-${rank}">${rank}</span><span class="weak-name">${escapeHtml(name)}</span></span>
            <span class="weak-rate">${rate}%</span>
          </div>
          <div class="weak-progress">
            <div class="weak-progress-fill" style="width:${Math.min(100, rate)}%"></div>
          </div>
        </div>
      `;
    }).join('');
  }

  // ---------- 渲染习惯打卡 ----------
  function renderHabitInfo() {
    const r = weeklyReport || dailyReport || {};
    const habit = r.habit || r.habits || {};
    // 连续打卡天数：优先读 habit_streaks 数组（后端 weekly 返回），取最大连续天数
    let streak = habit.streak ?? habit.continuous_days ?? r.habit_streak ?? 0;
    const habitStreaks = r.habit_streaks || [];
    if (Array.isArray(habitStreaks) && habitStreaks.length) {
      streak = Math.max(...habitStreaks.map((h) => h.streak_days || 0));
    }
    const recentDays = habit.recent_7_days || habit.recent_days || r.habit_recent || [];
    const container = $('#habitInfo');

    // 本周习惯获得积分（points_summary.by_source.habit）
    const pointsSummary = r.points_summary || {};
    const habitPoints = (pointsSummary.by_source && pointsSummary.by_source.habit) || 0;
    const dayLabels = ['一', '二', '三', '四', '五', '六', '日'];
    const days = recentDays.slice(-7);
    const daysHtml = days.map((done, i) => {
      const isDone = typeof done === 'boolean' ? done : Boolean(done?.completed ?? done?.done);
      return `<div class="habit-day ${isDone ? 'done' : 'miss'}" title="周${dayLabels[i]}：${isDone ? '已打卡' : '未打卡'}">${dayLabels[i]}</div>`;
    }).join('');

    container.innerHTML = `
      <div class="habit-streak">
        <div class="habit-streak-num">${streak}</div>
        <div class="habit-streak-label">连续打卡天数</div>
      </div>
      ${days.length ? `<div class="habit-days" aria-label="近7日打卡情况">${daysHtml}</div>` : '<p class="habit-unavailable">暂无近7日逐日打卡数据</p>'}
      <p class="habit-points">本周习惯获得：<strong>${habitPoints} 分</strong></p>`;
  }

  // ---------- 渲染宠物成长 ----------
  function renderPetGrowth() {
    const r = weeklyReport || dailyReport || {};
    const pet = r.pet || {};
    const level = pet.level ?? r.pet_level ?? 1;
    const exp = pet.exp ?? pet.experience ?? r.pet_exp ?? 0;
    const expMax = pet.exp_max ?? pet.exp_to_next ?? (level * 100);
    const name = pet.name || '小九';
    const colorScheme = pet.color_scheme || pet.color || 'orange';
    const accessory = pet.equipped_item || pet.accessory || null;
    const container = $('#petGrowth');

    container.innerHTML = `
      <div class="pet-growth-sprite pet-sprite-container">
        ${renderPetSprite('happy', { colorScheme, accessory, size: 120 })}
      </div>
      <div class="pet-growth-info">
        <div class="pet-growth-level">${escapeHtml(name)} · Lv.${level}</div>
        <div class="progress-bar"><div class="progress-bar-fill" style="width:${Math.min(100, (exp / expMax) * 100)}%"></div></div>
        <div class="pet-growth-exp">经验 ${exp}/${expMax}</div>
      </div>
    `;
  }

  // ---------- 填充系统设置 ----------
  // 设置存在 child_settings 表（GET /reports/settings）。
  // 以前是从日报里猜字段，而后端根本没有 settings 路由，读和写都是坏的。
  async function fillSettings() {
    if (!currentChildId) return;
    const childId = currentChildId;
    studyTimeLimit = null;
    try {
      const res = await api.get('/reports/settings', { child_id: childId });
      if (String(currentChildId) !== String(childId)) return; // 期间切了孩子，丢弃旧响应
      const s = (res && res.settings) || {};
      $('#setStudyLimit').value = s.study_time_limit ?? '';
      $('#setDailyGoal').value = s.daily_goal ?? '';
      const limit = Number(s.study_time_limit);
      studyTimeLimit = Number.isFinite(limit) && limit > 0 ? limit : null;
    } catch (e) {
      // 拿不到就留空，不影响其他区块
      if (String(currentChildId) !== String(childId)) return;
    }
    // 设置比日报/周报晚到：拿到后重画统计卡的上限明细和周趋势图的上限线
    renderStatsCards();
    renderWeeklyChart();
  }

  // ---------- 保存系统设置 ----------
  async function saveSettings() {
    const studyLimit = $('#setStudyLimit').value;
    const dailyGoal = $('#setDailyGoal').value;

    if (studyLimit === '' && dailyGoal === '') {
      showToast('请填写要保存的设置', 'error');
      return;
    }

    const body = {
      child_id: currentChildId,
    };
    if (studyLimit !== '') body.study_time_limit = Number(studyLimit);
    if (dailyGoal !== '') body.daily_goal = Number(dailyGoal);

    try {
      showLoading('保存中...');
      await api.put('/reports/settings', body);
      if (studyLimit !== '') {
        const limit = Number(studyLimit);
        studyTimeLimit = Number.isFinite(limit) && limit > 0 ? limit : null;
        renderStatsCards();
        renderWeeklyChart();
      }
      $('#settingsStatus').textContent = '设置已保存';
      hideLoading();
      showToast('设置已保存', 'success');
    } catch (error) {
      $('#settingsStatus').textContent = '保存失败，请重试';
      hideLoading();
      showToast(error.message || '保存失败', 'error');
      console.error('保存设置失败:', error);
    }
  }

  // ---------- 导出学习报告 ----------
  function exportReport() {
    (async () => {
      try {
        showLoading('导出报告中...');
        const token = auth.getToken();
        const url = (window.API_BASE || '/api') + '/reports/export';
        const params = new URLSearchParams();
        params.set('child_id', currentChildId);
        params.set('date', getToday());

        const resp = await fetch(`${url}?${params.toString()}`, {
          method: 'GET',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });

        if (!resp.ok) {
          // 如果导出接口不存在，用本地数据生成简单报告
          hideLoading();
          generateLocalReport();
          return;
        }

        const blob = await resp.blob();
        hideLoading();

        const downloadUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = downloadUrl;
        a.download = `学习报告_${getToday()}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(downloadUrl);
        showToast('报告导出成功', 'success');
      } catch (error) {
        hideLoading();
        // 降级：本地生成报告
        generateLocalReport();
      }
    })();
  }

  /** 当后端导出接口不可用时，用本地数据生成 CSV 报告 */
  function generateLocalReport() {
    const r = dailyReport || {};
    const child = children.find((c) => String(c.id) === String(currentChildId));
    const childName = child ? (child.nickname || child.username) : '儿童';

    const rows = [
      ['学习报告', ''],
      ['儿童', childName],
      ['日期', getToday()],
      [''],
      ['项目', '数值'],
      ['今日学习时长(分钟)', r.study_time ?? r.study_minutes ?? 0],
      ['今日答题数', r.question_count ?? r.total_questions ?? 0],
      ['正确率(%)', r.correct_rate ?? r.accuracy ?? 0],
      ['获得积分', r.points ?? r.points_earned ?? 0],
    ];

    // 添加科目错题统计
    const subjects = r.subjects || r.wrong_by_subject || {};
    if (Object.keys(subjects).length) {
      rows.push(['']);
      rows.push(['科目错题统计', '数量']);
      Object.entries(subjects).forEach(([k, v]) => {
        rows.push([subjectInfo(k).name, v]);
      });
    }

    // 添加薄弱知识点
    const weak = r.weak_points || r.weak_knowledge || [];
    if (weak.length) {
      rows.push(['']);
      rows.push(['薄弱知识点', '错误率(%)']);
      weak.forEach((w) => {
        rows.push([w.name || w.knowledge_point || '', w.error_rate ?? w.wrong_rate ?? 0]);
      });
    }

    // 转 CSV（加 BOM 防止中文乱码）
    const csv = '\ufeff' + rows.map((row) =>
      row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')
    ).join('\n');

    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const downloadUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = `学习报告_${childName}_${getToday()}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(downloadUrl);
    showToast('已导出本地报告', 'success');
  }

  // ---------- 切换到儿童模式 ----------
  function switchToChildMode() {
    if (!children.length) {
      showToast('暂无可切换的儿童账号', 'error');
      return;
    }

    // 如果只有一个儿童，直接切换
    if (children.length === 1) {
      doSwitch(children[0].id);
      return;
    }

    // 多个儿童，弹窗选择
    const optionsHtml = children.map((c) => {
      const name = c.nickname || c.username || '儿童';
      return `<button class="btn-secondary" type="button" data-child-id="${c.id}">${escapeHtml(name)}</button>`;
    }).join('');

    showModal({
      title: '选择儿童账号',
      content: `<p class="modal-copy">选择要切换到的儿童模式</p><div id="childOptions" class="modal-options">${optionsHtml}</div>`,
      confirmText: '取消',
      showCancel: false,
      onConfirm: () => {},
    });

    document.querySelectorAll('#childOptions button').forEach((btn) => {
      btn.addEventListener('click', () => {
        closeModal();
        doSwitch(btn.dataset.childId);
      });
    });
  }

  async function doSwitch(childId) {
    try {
      showLoading('切换中...');
      // 备份家长会话，便于儿童模式下"返回家长模式"
      const curToken = auth.getToken();
      const curUser = auth.getUser();
      if (curToken && curUser && curUser.role === 'parent') {
        auth.saveParentSession(curToken, curUser);
      }
      const res = await api.post(`/auth/switch/${childId}`);
      // 保存返回的儿童 token 和用户信息（关键：不保存则仍是家长身份）
      const data = res.data || res;
      if (data.token) {
        auth.setToken(data.token);
      }
      if (data.user) {
        auth.setUser(data.user);
      }
      hideLoading();
      showToast('已切换到儿童模式', 'success');
      // 跳转到儿童首页
      setTimeout(() => {
        window.location.href = 'daily-practice.html';
      }, 800);
    } catch (error) {
      hideLoading();
      showToast(error.message || '切换失败', 'error');
      console.error('切换儿童模式失败:', error);
    }
  }
})();

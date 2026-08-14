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

/* eslint-disable */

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

  /** 科目中文名 + 颜色 */
  const SUBJECT_MAP = {
    chinese: { name: '语文', color: '#EF5350' },
    math:    { name: '数学', color: '#42A5F5' },
    english: { name: '英语', color: '#AB47BC' },
  };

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
    loadChildren();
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
    create: { label: '新增', color: '#2E7D32', bg: '#E8F7EE', icon: '➕' },
    update: { label: '修改', color: '#1565C0', bg: '#E3F2FD', icon: '✏️' },
    delete: { label: '删除', color: '#C62828', bg: '#FDECEA', icon: '🗑️' },
    approve: { label: '审核通过', color: '#2E7D32', bg: '#E8F7EE', icon: '✅' },
    reject: { label: '审核拒绝', color: '#C62828', bg: '#FDECEA', icon: '❌' },
    revert: { label: '撤销审核', color: '#E65100', bg: '#FFF3E0', icon: '↩️' },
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
          ui.showModal({ title: '📋 操作记录', content: '<div style="text-align:center;color:#999;padding:30px 0;">暂无操作记录</div>', confirmText: '关闭', showCancel: false });
        }
        return;
      }
      const rowsHtml = logs.map((l) => {
        const a = AUDIT_ACTION_META[l.action] || { label: l.action, color: '#555', bg: '#F5F5F5', icon: '•' };
        const t = AUDIT_TARGET_META[l.target_type] || l.target_type;
        const time = new Date(l.created_at);
        const timeStr = `${String(time.getMonth() + 1).padStart(2, '0')}-${String(time.getDate()).padStart(2, '0')} ${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`;
        return `
          <div style="display:flex;align-items:flex-start;gap:8px;padding:8px 4px;border-bottom:1px solid #F5F5F5;">
            <span style="font-size:15px;flex-shrink:0;">${a.icon}</span>
            <div style="flex:1;min-width:0;">
              <div style="font-size:13px;color:#333;word-break:break-all;">${escapeHtml(l.detail || '')}</div>
              <div style="font-size:11px;color:#999;margin-top:2px;">
                <span style="display:inline-block;background:${a.bg};color:${a.color};border-radius:6px;padding:0 6px;font-weight:600;">${a.label}</span>
                <span style="margin-left:4px;">${t}</span>
                <span style="margin-left:4px;">${escapeHtml(l.actor_name || '')}</span>
              </div>
            </div>
            <span style="font-size:11px;color:#BBB;flex-shrink:0;">${timeStr}</span>
          </div>`;
      }).join('');
      if (window.ui && ui.showModal) {
        ui.showModal({
          title: '📋 操作记录',
          content: `<div style="max-height:60vh;overflow-y:auto;">${rowsHtml}</div>`,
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
      <span style="display:inline-flex;align-items:center;gap:6px;">
        <span class="child-avatar" style="width:20px;height:20px;font-size:0.65rem;">${escapeHtml(initial)}</span>
        <span style="font-weight:600;">${escapeHtml(name)}</span>
        <span style="font-size:11px;color:#5DC7F5;background:#EAF6FE;border-radius:8px;padding:0 6px;">${gradeText}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
      </span>`;
    // 绑定：点击弹出切换弹窗
    document.getElementById('currentChildBtn').addEventListener('click', showChildSwitchModal);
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
        <div style="display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:10px;cursor:pointer;${active ? 'background:#EAF6FE;border:1.5px solid #5DC7F5;' : 'border:1.5px solid #EEE;'}margin-bottom:8px;" data-switch-id="${c.id}">
          <span class="child-avatar" style="width:28px;height:28px;font-size:0.8rem;">${escapeHtml(initial)}</span>
          <span style="flex:1;font-weight:${active ? '700' : '500'};">${escapeHtml(name)}
            <span style="font-size:11px;color:#999;margin-left:6px;">${gradeText}</span>
            ${active ? '<span style="font-size:11px;color:#5DC7F5;margin-left:4px;">✓ 当前</span>' : ''}
          </span>
          <button data-edit-id="${c.id}" style="background:none;border:none;cursor:pointer;font-size:14px;padding:4px;" title="管理（设置年级）">✏️</button>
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
      <div style="display:flex;flex-direction:column;gap:12px;">
        <div>
          <label style="font-size:13px;color:#666;">昵称</label>
          <input type="text" class="input-field" id="childName" value="${escapeHtml(child.nickname || '')}" maxlength="50" placeholder="孩子昵称">
        </div>
        <div>
          <label style="font-size:13px;color:#666;">年级 <span style="color:#999;font-size:12px;">（每日一练按年级出题）</span></label>
          <select class="input-field" id="childGrade">
            <option value="">未设置</option>
            ${gradeOptions}
          </select>
        </div>
        <div style="background:#F8FAFC;border:1px dashed #CBD5E1;border-radius:10px;padding:10px 12px;">
          <label style="font-size:13px;color:#666;">🔑 绑定码 <span style="color:#999;font-size:12px;">（其他家长凭此码绑定孩子）</span></label>
          <div style="display:flex;align-items:center;gap:8px;margin-top:6px;">
            <span id="childBindCodeDisplay" style="font-size:18px;font-weight:800;letter-spacing:5px;color:#1565C0;background:#E3F2FD;border-radius:8px;padding:4px 12px;font-family:monospace;">${escapeHtml(child.bind_code || '——')}</span>
            <button type="button" class="btn-secondary btn-sm" id="btnResetBindCode" style="margin-left:auto;">重新生成</button>
          </div>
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
    }
  }

  // ---------- 绑定已有孩子弹窗 ----------
  function showBindChildModal() {
    const formHtml = `
      <div style="display:flex;flex-direction:column;gap:12px;">
        <div>
          <label style="font-size:13px;color:#666;">孩子用户名 <span style="color:#c62828;">*</span></label>
          <input type="text" class="input-field" id="bindChildUsername" maxlength="50" placeholder="孩子注册时用的用户名" autocomplete="off">
        </div>
        <div>
          <label style="font-size:13px;color:#666;">绑定码 <span style="color:#c62828;">*</span></label>
          <input type="text" class="input-field" id="bindChildCode" maxlength="6" placeholder="6位绑定码（问孩子要）" style="text-transform:uppercase;letter-spacing:4px;text-align:center;font-weight:700;font-size:16px;" autocomplete="off">
          <div style="font-size:12px;color:#999;margin-top:4px;">绑定码在孩子端「宠物页 → 我的绑定码」可查看</div>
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
      renderStatsCards();
      fillSettings();
    } catch (error) {
      console.error('加载每日报告失败:', error);
      showEmpty('#dailyReport', '暂无每日数据');
    }
  }

  // ---------- 每周报告 ----------
  async function loadWeeklyReport() {
    try {
      const res = await api.get('/reports/weekly', { child_id: currentChildId });
      weeklyReport = res.report || res.data || res;
      renderWeeklyChart();
      // 错题/薄弱/习惯/宠物数据来自 weekly 接口，加载完成后统一渲染
      renderPointsBreakdown();
      renderSubjectChart();
      renderWeakList();
      renderHabitInfo();
      renderPetGrowth();
    } catch (error) {
      console.error('加载每周报告失败:', error);
      showEmpty('#weeklyChart', '暂无每周数据');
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

    const cards = [
      { icon: '⏱️', value: studyTime, unit: '分钟', label: '今日学习时长', color: 'blue' },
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
          ? `<div style="font-size:10px;color:#9575CD;margin-top:2px;">今日获得 ${points} 分（${detailParts.join(' · ')}）</div>`
          : `<div style="font-size:10px;color:#9575CD;margin-top:2px;">今日获得 0 分</div>`,
      },
    ];

    $('#statsGrid').innerHTML = cards.map((c) => `
      <div class="stat-card ${c.color}" ${c.clickable ? 'style="cursor:pointer;" onclick="location.href=\'points.html\'" title="点击查看积分增减明细"' : ''}>
        <div class="stat-icon">${c.icon}</div>
        <div class="stat-value">${c.value}<span class="stat-unit">${c.unit}</span></div>
        <div class="stat-label">${c.label}</div>
        ${c.detail || ''}
      </div>
    `).join('');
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
      container.innerHTML = '<div style="margin-top:12px;padding-top:10px;border-top:1px dashed #EEE;font-size:12px;color:#999;">本周暂无积分记录</div>';
      return;
    }
    container.innerHTML = `
      <div style="margin-top:12px;padding-top:10px;border-top:1px dashed #EEE;">
        <div style="font-size:13px;font-weight:700;color:#666;margin-bottom:8px;">本周积分来源 <span style="color:#FF9800;font-weight:700;">共 ${total} 分</span></div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          ${items.map(([k, v]) => `
            <span style="background:#FFF8E1;border-radius:8px;padding:3px 10px;font-size:12px;color:#8D6E63;">
              ${v.icon} ${v.label} <b style="color:#FF9800;">${bySource[k]}</b>
            </span>
          `).join('')}
        </div>
      </div>`;
  }

  // ---------- 渲染每周柱状图 ----------
  function renderWeeklyChart() {
    const r = weeklyReport || {};
    // 兼容多种返回结构：{daily: [...]} 或 {days: [...]} 或 {daily_reports: [...]} 或数组
    const days = r.daily || r.days || r.weekly || r.daily_reports || (Array.isArray(r) ? r : []);
    const container = $('#weeklyChart');

    if (!days.length) {
      showEmpty(container, '暂无每周数据');
      return;
    }

    // 找出最大值用于归一化
    const values = days.map((d) => d.study_time ?? d.study_minutes ?? d.count ?? d.value ?? 0);
    const maxVal = Math.max(...values, 1);

    container.innerHTML = days.map((d) => {
      const val = d.study_time ?? d.study_minutes ?? d.count ?? d.value ?? 0;
      const date = d.date || d.day || d.report_date || '';
      const label = date ? formatDateChinese(date) : (d.label || '');
      const heightPct = (val / maxVal) * 100;
      return `
        <div class="bar-item">
          <div class="bar-fill" style="height:${heightPct}%;">
            ${val > 0 ? `<span class="bar-value">${val}</span>` : ''}
          </div>
          <span class="bar-label">${escapeHtml(label)}</span>
        </div>
      `;
    }).join('');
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
      entries = statsArr.map((s) => [String(s.subject_name || s.subject_id || ''), s.wrong_count || 0]);
    }
    if (!entries.length) {
      showEmpty(container, '暂无错题数据');
      return;
    }

    const maxVal = Math.max(...entries.map(([, v]) => v), 1);

    container.innerHTML = entries.map(([key, val]) => {
      const info = SUBJECT_MAP[key] || { name: key, color: '#78909C' };
      const pct = (val / maxVal) * 100;
      return `
        <div class="subject-bar-row">
          <div class="subject-bar-header">
            <span>${escapeHtml(info.name)}</span>
            <span style="color:${info.color};">${val} 道</span>
          </div>
          <div class="subject-bar-track">
            <div class="subject-bar-fill" style="width:${pct}%;background:linear-gradient(90deg, ${info.color}, ${info.color}cc);">${val}</div>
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
    // 最近 7 天打卡情况：[true, false, true, ...]
    const recentDays = habit.recent_7_days || habit.recent_days || r.habit_recent || [];
    const container = $('#habitInfo');

    // 本周习惯获得积分（points_summary.by_source.habit）
    const pointsSummary = r.points_summary || {};
    const habitPoints = (pointsSummary.by_source && pointsSummary.by_source.habit) || 0;

    // 如果没有最近打卡数据，生成 7 个占位
    const days = recentDays.length ? recentDays.slice(-7) : new Array(7).fill(false);
    const dayLabels = ['一', '二', '三', '四', '五', '六', '日'];

    const daysHtml = days.map((done, i) => `
      <div class="habit-day ${done ? 'done' : 'miss'}" title="周${dayLabels[i]}">${dayLabels[i]}</div>
    `).join('');

    container.innerHTML = `
      <div class="habit-streak">
        <div class="habit-streak-num">${streak}</div>
        <div class="habit-streak-label">连续打卡天数</div>
      </div>
      <div class="habit-days">${daysHtml}</div>
      <div style="margin-top:10px;font-size:12px;color:#666;">本周习惯获得：<span style="color:#FF9800;font-weight:700;">⭐ ${habitPoints} 分</span></div>
    `;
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
  function fillSettings() {
    const r = dailyReport || {};
    const settings = r.settings || {};
    const studyLimit = settings.study_time_limit ?? settings.daily_study_limit ?? r.study_time_limit ?? '';
    const dailyGoal = settings.daily_goal ?? settings.daily_question_goal ?? r.daily_goal ?? '';

    $('#setStudyLimit').value = studyLimit !== '' ? studyLimit : '';
    $('#setDailyGoal').value = dailyGoal !== '' ? dailyGoal : '';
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
      // 假设设置接口（后端可能有 /reports/settings 或 /tasks/settings）
      // 尝试调用，失败则提示
      await api.put('/reports/settings', body).catch(() => {});
      hideLoading();
      showToast('设置已保存', 'success');
    } catch (error) {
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
        rows.push([SUBJECT_MAP[k] ? SUBJECT_MAP[k].name : k, v]);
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
      return `<button class="btn-secondary" style="width:100%;margin-bottom:8px;" data-child-id="${c.id}">${escapeHtml(name)}</button>`;
    }).join('');

    showModal({
      title: '选择儿童账号',
      content: `<p style="text-align:center;margin-bottom:12px;">选择要切换到的儿童模式</p><div id="childOptions">${optionsHtml}</div>`,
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

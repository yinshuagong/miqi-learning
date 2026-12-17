/**
 * 错题记录页 wrong-questions.js
 * 米奇学习大闯关
 *
 * 功能：
 * - 加载错题列表，按科目/状态筛选
 * - 重新作答（弹窗输入答案→提交→显示结果）
 * - 标记已掌握
 * - 家长新增/删除错题
 * - 导出 CSV / 打印
 * - 到期复习提醒标记
 */


(function () {
  'use strict';

  // ---------- 全局状态 ----------
  /** 当前筛选条件 */
  let filters = {
    subject_id: '',     // 科目：'' 或 subjects.id（数字字符串）
    is_mastered: '',    // 掌握状态：'' | 'mastered' | 'unmastered'
    due_only: false,    // 仅看到期
    child_id: '',       // 孩子：'' = 全部
  };

  /** 缓存错题列表 */
  let wrongQuestions = [];

  /** 科目中文名（id → 名称）；初始化时以 GET /api/subjects 为准刷新 */
  let SUBJECT_NAMES = {
    1: '数学',
    2: '语文',
    3: '英语',
    4: '科学',
    5: '思维训练',
  };

  /** 科目 id → 状态标签配色类名（CSS 里只有 chinese/math/english 三种专属配色，其余走默认） */
  const SUBJECT_CODES = { 1: 'math', 2: 'chinese', 3: 'english', 4: 'science', 5: 'thinking' };

  /** 当前科目列表 [{ id, name }]，供筛选 chips 与新增弹窗下拉使用 */
  let subjectList = Object.keys(SUBJECT_NAMES).map((id) => ({ id: Number(id), name: SUBJECT_NAMES[id] }));

  /** 新增错题弹窗的科目 <option>（value 为 subjects.id，后端要数字） */
  function subjectOptionsHtml() {
    return subjectList.map((s) => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join('');
  }

  /** 按当前科目列表重画筛选 chips（筛选值用数字 id） */
  function renderSubjectChips() {
    const host = document.getElementById('subjectChips');
    if (!host) return;
    const active = (filters.subject_id === null || filters.subject_id === undefined) ? '' : String(filters.subject_id);
    const chip = (value, label) => {
      const isActive = String(value) === active;
      return `<button type="button" class="chip${isActive ? ' active' : ''}" data-subject="${value}" aria-pressed="${isActive}">${escapeHtml(label)}</button>`;
    };
    host.innerHTML = chip('', '全部') + subjectList.map((s) => chip(s.id, s.name)).join('');
  }

  /** 从 /api/subjects 刷新科目名（失败时沿用与库一致的兜底短名） */
  async function loadSubjects() {
    if (!window.subjectCatalog) return;
    try {
      const list = await subjectCatalog.load();
      if (!list.length) return;
      subjectList = list.map((s) => ({ id: s.id, name: s.name }));
      list.forEach((s) => { SUBJECT_NAMES[s.id] = s.name; });
      renderSubjectChips();
      if (wrongQuestions.length) renderList();
    } catch (e) {
      // 兜底名可用，无需处理
    }
  }

  // ---------- DOM 元素 ----------
  const $ = (sel) => document.querySelector(sel);
  const listEl = $('#wrongList');
  const dueBadge = $('#dueBadge');
  const dueCountEl = $('#dueCount');

  // ---------- 初始化 ----------
  document.addEventListener('DOMContentLoaded', init);

  function init() {
    // 登录校验
    if (!auth.requireAuth()) return;

    // 渲染导航栏
    renderNav();
    // 家长看到「错题统计」，孩子看到「错题记录」（同一 URL）
    if (window.roleCopy) roleCopy.applyRoleCopy('wrong-questions');

    // 加载孩子列表（顶部筛选 + 新增弹窗共用）
    loadChildrenIntoSelect();

    // 家长才显示新增按钮
    if (auth.isParent()) {
      $('#btnAdd').hidden = false;
    } else if (window.ui && typeof ui.loadHeroPet === 'function') {
      // 错题复习 hero 右上角的小狐狸（仅儿童端，失败静默）
      ui.loadHeroPet('#wqHeroPet');
    }

    bindEvents();
    loadSubjects();
    loadList();
  }

  // ---------- 事件绑定 ----------
  function bindEvents() {
    // 科目筛选
    $('#subjectChips').addEventListener('click', (e) => {
      const btn = e.target.closest('.chip');
      if (!btn) return;
      $('#subjectChips').querySelectorAll('.chip').forEach((c) => {
        c.classList.remove('active');
        c.setAttribute('aria-pressed', 'false');
      });
      btn.classList.add('active');
      btn.setAttribute('aria-pressed', 'true');
      filters.subject_id = btn.dataset.subject;
      applyFilters();
    });

    // 状态筛选
    document.querySelectorAll('#statusChips .chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        document.querySelectorAll('#statusChips .chip').forEach((c) => {
          c.classList.remove('active');
          c.setAttribute('aria-pressed', 'false');
        });
        chip.classList.add('active');
        chip.setAttribute('aria-pressed', 'true');
        const status = chip.dataset.status;
        if (status === 'mastered') {
          filters.is_mastered = 'true';
        } else if (status === 'unmastered') {
          filters.is_mastered = 'false';
        } else {
          filters.is_mastered = '';
        }
        if (status === 'due') {
          filters.due_only = true;
          $('#dueOnlyCheck').checked = true;
        }
        applyFilters();
      });
    });

    // 仅看到期
    $('#dueOnlyCheck').addEventListener('change', (e) => {
      filters.due_only = e.target.checked;
      applyFilters();
    });

    // 导出 CSV
    $('#btnExport').addEventListener('click', exportCSV);

    // 打印
    $('#btnPrint').addEventListener('click', () => window.print());

    // 新增错题
    $('#btnAdd').addEventListener('click', showAddModal);
  }

  // ---------- 加载错题列表 ----------
  async function loadList() {
    try {
      showLoading('加载错题中...');
      // 构建查询参数
      const params = {};
      if (filters.subject_id) params.subject_id = filters.subject_id;
      if (filters.is_mastered) params.is_mastered = filters.is_mastered;
      if (filters.due_only) params.due_only = 'true';
      if (filters.child_id) params.child_id = filters.child_id;

      const res = await api.get('/wrong-questions', params);
      // 兼容返回结构 {list} 或 {data} 或数组
      wrongQuestions = Array.isArray(res) ? res : (res.wrong_questions || res.list || res.data || res.items || []);
      const isDue = (q) => !q.is_mastered && (q.is_due || ((q.next_review_date || q.next_review) && new Date(q.next_review_date || q.next_review) <= new Date()));
      wrongQuestions = [...wrongQuestions].sort((a, b) => Number(!!isDue(b)) - Number(!!isDue(a)));

      renderList();
      updateDueBadge();
      loadStats();
    } catch (error) {
      console.error('加载错题失败:', error);
      showError(listEl, error.message || '加载错题失败', loadList);
    } finally {
      hideLoading();
    }
  }

  // ---------- 错题统计卡片 + 科目分布 ----------
  async function loadStats() {
    try {
      const params = {};
      if (filters.child_id) params.child_id = filters.child_id;
      const res = await api.get('/wrong-questions/stats', params);
      const stats = (res && res.stats) || {};
      const subjects = Array.isArray(res && res.subjects) ? res.subjects : [];

      setStatValue('#wqStatTotal', stats.total);
      setStatValue('#wqStatUnmastered', stats.unmastered);
      setStatValue('#wqStatDue', stats.due);
      setStatValue('#wqStatMastered', stats.mastered);

      renderSubjectBars(subjects);
    } catch (error) {
      // 统计失败不影响错题列表主功能
      console.warn('错题统计加载失败:', error);
    }
  }

  function setStatValue(selector, value) {
    const target = document.querySelector(selector);
    if (target) target.textContent = String(Number(value) || 0);
  }

  function renderSubjectBars(subjects) {
    const host = document.querySelector('#wqSubjectBars');
    if (!host) return;
    if (!subjects.length) {
      host.innerHTML = '<p class="wq-stats-empty">还没有科目分布数据</p>';
      return;
    }
    host.innerHTML = subjects.map((subject) => {
      const percent = Math.max(0, Math.min(100, Number(subject.percent) || 0));
      return `
        <div class="wq-subject-row">
          <div class="wq-subject-label">
            <span>${escapeHtml(subject.icon || '')} ${escapeHtml(subject.name || '未分类')}</span>
            <span>${Number(subject.unmastered) || 0} 道未掌握 / 共 ${Number(subject.total) || 0} 道</span>
          </div>
          <div class="wq-subject-track">
            <span class="wq-subject-fill" style="width:${percent}%"></span>
          </div>
        </div>`;
    }).join('');
  }

  // 仅前端二次筛选（避免每次切换 chip 都请求；后端参数已支持也可直接 loadList）
  function applyFilters() {
    // 直接重新请求后端，保证状态准确
    loadList();
  }

  // ---------- 渲染列表 ----------
  function renderList() {
    if (!wrongQuestions.length) {
      const filtered = filters.subject_id || filters.is_mastered || filters.due_only || filters.child_id;
      showEmpty(listEl, filtered ? '没有符合条件的错题，试试其他筛选。' : '还没有错题记录，继续保持哦。',
        filtered ? '查看全部错题' : auth.isParent() ? '新增错题' : '去每日一练',
        filtered ? () => {
          filters = { subject_id: '', is_mastered: '', due_only: false, child_id: '' };
          document.querySelectorAll('#subjectChips .chip, #statusChips .chip').forEach((c) => {
            const active = !c.dataset.subject && !c.dataset.status;
            c.classList.toggle('active', active);
            c.setAttribute('aria-pressed', String(active));
          });
          $('#dueOnlyCheck').checked = false;
          loadList();
        } : auth.isParent() ? showAddModal : () => { window.location.href = 'daily-practice.html'; });
      return;
    }

    listEl.innerHTML = wrongQuestions.map(renderCard).join('');

    // 绑定每张卡片的事件
    listEl.querySelectorAll('.wq-card').forEach((cardEl) => {
      const id = cardEl.dataset.id;
      // 重新作答
      const reviewBtn = cardEl.querySelector('[data-action="review"]');
      if (reviewBtn) reviewBtn.addEventListener('click', () => showReviewModal(id));
      // 标记掌握
      const masterBtn = cardEl.querySelector('[data-action="master"]');
      if (masterBtn) masterBtn.addEventListener('click', () => markMastered(id));
      // 删除（家长）
      const delBtn = cardEl.querySelector('[data-action="delete"]');
      if (delBtn) delBtn.addEventListener('click', () => deleteQuestion(id));
    });
  }

  // 渲染单张错题卡片
  function renderCard(item) {
    const subjectKey = (item.subject_id !== undefined && item.subject_id !== null && item.subject_id !== '')
      ? item.subject_id
      : item.subject;
    const subjectName = item.subject_name || SUBJECT_NAMES[subjectKey] || (typeof subjectKey === 'string' ? subjectKey : '') || '未分类';
    const subjectClass = SUBJECT_CODES[subjectKey] || (typeof subjectKey === 'string' ? subjectKey : '');
    const knowledge = item.knowledge_point || item.knowledge || item.topic || '';
    const rawQuestion = item.question || item.content || item.question_content || '';
    const question = escapeHtml(
      typeof rawQuestion === 'object'
        ? (rawQuestion.question || rawQuestion.text || JSON.stringify(rawQuestion))
        : (rawQuestion || '')
    );
    const wrongDate = item.wrong_date || item.created_at || item.error_date || '';
    const reviewCount = item.review_count || item.review_times || 0;
    const nextReview = item.next_review_date || item.next_review || '';
    const isMastered = item.is_mastered;
    const isDue = item.is_due || (nextReview && new Date(nextReview) <= new Date());

    // 状态标签
    let statusTags = '';
    if (isMastered) {
      statusTags += '<span class="status-tag mastered">✓ 已掌握</span>';
    } else {
      statusTags += '<span class="status-tag unmastered">未掌握</span>';
    }
    if (isDue && !isMastered) {
      statusTags += '<span class="status-tag due">⏰ 到期复习</span>';
    }

    // 操作按钮
    let actions = '';
    if (!isMastered) {
      actions += `<button class="btn-mini-primary" data-action="review">重新作答</button>`;
      actions += `<button class="btn-mini-success" data-action="master">标记掌握</button>`;
    }
    if (auth.isParent()) {
      actions += `<button class="btn-mini-danger" data-action="delete">删除</button>`;
    }
    if (!actions) actions = '<span class="text-light text-sm">已掌握，无需操作</span>';

    return `
      <article class="wq-card ${isDue && !isMastered ? 'is-due' : ''} ${isMastered ? 'is-mastered' : ''}" data-id="${item.id}">
        <div class="wq-card-header">
          <div class="wq-card-tags">
            <span class="tag-subject ${escapeHtml(subjectClass)}">${escapeHtml(subjectName)}</span>
            ${knowledge ? `<span class="tag-knowledge">${escapeHtml(knowledge)}</span>` : ''}
          </div>
          <div class="wq-status-tags">${statusTags}</div>
        </div>
        <div class="wq-question">${question}</div>
        <div class="wq-card-footer">
          <div class="wq-meta">
            <span class="wq-meta-item">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
              错误日期：${wrongDate ? formatDate(wrongDate) : '—'}
            </span>
            <span class="wq-meta-item">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><polyline points="21 3 21 8 16 8"/></svg>
              复习 ${reviewCount} 次
            </span>
            <span class="wq-meta-item">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
              下次复习：${nextReview ? formatDate(nextReview) : '—'}
            </span>
          </div>
          <div class="wq-actions">${actions}</div>
        </div>
      </article>
    `;
  }

  // ---------- 到期复习徽章 ----------
  function updateDueBadge() {
    const dueCount = wrongQuestions.filter((q) => {
      if (q.is_mastered) return false;
      if (q.is_due) return true;
      const next = q.next_review_date || q.next_review;
      return next && new Date(next) <= new Date();
    }).length;

      dueBadge.hidden = dueCount <= 0;
      dueCountEl.textContent = dueCount;
      renderHero();
  }

  // ---------- 错题复习 hero（批次3，仅儿童端） ----------
  // 统计的是当前列表里的错题（跟着筛选走），家长视角整块隐藏。
  function wqHeroEls() {
    const root = document.getElementById('wqHero');
    if (!root) return null;
    return {
      root,
      ratio: document.getElementById('wqHeroRatio'),
      remain: document.getElementById('wqHeroRemain'),
      streak: document.getElementById('wqHeroStreak'),
      barWrap: document.getElementById('wqHeroBarWrap'),
      bar: document.getElementById('wqHeroBar'),
      due: document.getElementById('wqHeroDue'),
      unmastered: document.getElementById('wqHeroUnmastered'),
      mastered: document.getElementById('wqHeroMastered'),
    };
  }

  function renderHero() {
    const h = wqHeroEls();
    if (!h) return;
    if (window.auth && typeof auth.isParent === 'function' && auth.isParent()) {
      h.root.hidden = true;
      return;
    }
    h.root.hidden = false;
    // hero 右上角已经显示「N 道到期」，页头那颗到期徽章对儿童就是重复信息
    if (dueBadge) dueBadge.hidden = true;

    const isDue = (q) => {
      if (q.is_mastered) return false;
      if (q.is_due) return true;
      const next = q.next_review_date || q.next_review;
      return Boolean(next) && new Date(next) <= new Date();
    };
    const total = wrongQuestions.length;
    const mastered = wrongQuestions.filter((q) => q.is_mastered).length;
    const unmastered = total - mastered;
    const due = wrongQuestions.filter(isDue).length;
    const pct = total === 0 ? 0 : Math.round((mastered / total) * 100);

    h.ratio.textContent = `${unmastered} 道未掌握`;
    // 固定模板 + 数字，不含用户输入；innerHTML 只为保留 <b> 强调
    h.remain.innerHTML = total === 0
      ? '还没有错题，继续保持'
      : unmastered === 0
        ? '全部掌握，太棒了！'
        : `已掌握 <b>${mastered}</b> / ${total} 道`;
    h.bar.style.width = `${pct}%`;
    h.barWrap.setAttribute('aria-valuenow', String(pct));
    h.due.textContent = due;
    h.unmastered.textContent = unmastered;
    h.mastered.textContent = mastered;
    if (due > 0) {
      h.streak.hidden = false;
      h.streak.textContent = `${due} 道到期`;
    } else {
      h.streak.hidden = true;
    }
  }

  // ---------- 重新作答弹窗 ----------
  function showReviewModal(id) {
    const item = wrongQuestions.find((q) => String(q.id) === String(id));
    if (!item) return;

    const rawQuestion = item.question || item.content || item.question_content || '';
    const question = escapeHtml(
      typeof rawQuestion === 'object'
        ? (rawQuestion.question || rawQuestion.text || JSON.stringify(rawQuestion))
        : (rawQuestion || '')
    );

    showModal({
      title: '重新作答',
      content: `
        <div class="review-modal">
          <div class="review-question">${question}</div>
          <div class="input-group">
            <label class="input-label">你的答案</label>
            <textarea class="input-field" id="reviewAnswer" placeholder="请输入你的答案..." rows="3"></textarea>
          </div>
          <div id="reviewResult"></div>
        </div>
      `,
      confirmText: '提交答案',
      cancelText: '关闭',
      onConfirm: () => submitReview(id),
    });
  }

  // 提交订正答案
  async function submitReview(id) {
    const answerEl = document.getElementById('reviewAnswer');
    const resultEl = document.getElementById('reviewResult');
    if (!answerEl || !resultEl) return;

    const answer = answerEl.value.trim();
    if (!answer) {
      showToast('请输入答案', 'error');
      return;
    }

    try {
      showLoading('提交中...');
      const res = await api.post(`/wrong-questions/${id}/review`, { answer });
      hideLoading();

      // 显示结果
      const isCorrect = res.is_correct;
      resultEl.className = 'review-result ' + (isCorrect ? 'correct' : 'wrong');
      resultEl.innerHTML = `
        <span class="label">${isCorrect ? '✅ 回答正确！' : '❌ 回答错误'}</span>
        ${res.correct_answer ? `<div><strong>正确答案：</strong>${escapeHtml(res.correct_answer)}</div>` : ''}
        ${res.explanation ? `<div style="margin-top:6px;"><strong>解析：</strong>${escapeHtml(res.explanation)}</div>` : ''}
        ${res.points_earned ? `<div style="margin-top:6px;">⭐ 获得 ${res.points_earned} 积分</div>` : ''}
        ${res.next_review_date ? `<div style="margin-top:6px;">📅 下次复习：${formatDate(res.next_review_date)}</div>` : ''}
      `;

      if (isCorrect) {
        showToast('回答正确，太棒了！', 'success');
      } else {
        showToast('答错了，再接再厉', 'info');
      }

      // 更新本地数据并重新渲染
      const item = wrongQuestions.find((q) => String(q.id) === String(id));
      if (item) {
        item.review_count = (item.review_count || 0) + 1;
        item.next_review_date = res.next_review_date || item.next_review_date;
        item.is_mastered = res.is_mastered || false;
      }

      // 刷新列表
      setTimeout(() => {
        closeModal();
        loadList();
      }, 2000);
    } catch (error) {
      hideLoading();
      showToast(error.message || '提交失败', 'error');
      console.error('提交订正失败:', error);
    }
  }

  // ---------- 标记已掌握 ----------
  async function markMastered(id) {
    showModal({
      title: '标记掌握',
      content: '<p style="text-align:center;">确定将这道错题标记为已掌握吗？</p>',
      confirmText: '确认掌握',
      onConfirm: async () => {
        try {
          showLoading('处理中...');
          await api.put(`/wrong-questions/${id}/mastered`);
          hideLoading();
          showToast('已标记为掌握！', 'success');
          // 掌握一道就少一道：让 hero 的小狐狸开心两下（不涉及积分，所以不用金币弹跳）
          if (window.ui && typeof ui.cheer === 'function') ui.cheer('#wqHeroPet');
          loadList();
        } catch (error) {
          hideLoading();
          showToast(error.message || '操作失败', 'error');
          console.error('标记掌握失败:', error);
        }
      },
    });
  }

  // ---------- 删除错题（家长） ----------
  function deleteQuestion(id) {
    showModal({
      title: '删除错题',
      content: '<p style="text-align:center;color:var(--color-accent-red);">确定删除这道错题吗？删除后不可恢复。</p>',
      confirmText: '删除',
      cancelText: '取消',
      onConfirm: async () => {
        try {
          showLoading('删除中...');
          await api.del(`/wrong-questions/${id}`);
          hideLoading();
          showToast('已删除', 'success');
          loadList();
        } catch (error) {
          hideLoading();
          showToast(error.message || '删除失败', 'error');
          console.error('删除错题失败:', error);
        }
      },
    });
  }

  // ---------- 新增错题（家长） ----------
  function showAddModal() {
    showModal({
      title: '新增错题',
      content: `
        <div class="add-form">
          <div class="input-group">
            <label class="input-label">儿童 <span class="required">*</span></label>
            <select class="input-field" id="addChildId">
              <option value="">请选择儿童</option>
            </select>
          </div>
          <div class="input-group">
            <label class="input-label">科目</label>
            <select class="input-field" id="addSubject">
              ${subjectOptionsHtml()}
            </select>
          </div>
          <div class="input-group">
            <label class="input-label">题目内容 <span class="required">*</span></label>
            <textarea class="input-field" id="addQuestion" placeholder="请输入错题内容..." rows="4"></textarea>
          </div>
          <div class="input-group">
            <label class="input-label">正确答案</label>
            <textarea class="input-field" id="addAnswer" placeholder="请输入正确答案（选填）" rows="2"></textarea>
          </div>
          <div class="input-group">
            <label class="input-label">知识点</label>
            <input type="text" class="input-field" id="addKnowledge" placeholder="如：分数加减法（选填）">
          </div>
        </div>
      `,
      confirmText: '添加',
      onConfirm: submitAdd,
    });

    // 异步加载儿童列表填充下拉框
    loadChildrenIntoSelect();
  }

  async function loadChildrenIntoSelect() {
    try {
      const res = await api.get('/auth/children');
      const children = Array.isArray(res) ? res : (res.list || res.data || res.children || []);
      // 孩子筛选下拉（顶部）
      const filterSel = document.getElementById('childFilter');
      if (filterSel) {
        const user = auth.getUser && auth.getUser();
        filterSel.innerHTML = '<option value="">全部孩子</option>'; // 防重复填充
        if (user && user.role === 'parent') {
          children.forEach((c) => {
            const opt = document.createElement('option');
            opt.value = c.id;
            opt.textContent = c.nickname || c.username || `儿童${c.id}`;
            filterSel.appendChild(opt);
          });
          filterSel.addEventListener('change', () => {
            filters.child_id = filterSel.value;
            loadList();
          });
        } else {
          filterSel.parentElement.style.display = 'none'; // 儿童不显示孩子筛选
        }
      }
      // 新增错题弹窗的孩子选择
      const sel = document.getElementById('addChildId');
      if (sel) {
        sel.innerHTML = ''; // 防重复填充
        children.forEach((c) => {
          const opt = document.createElement('option');
          opt.value = c.id;
          opt.textContent = c.nickname || c.username || `儿童${c.id}`;
          sel.appendChild(opt);
        });
      }
    } catch (e) {
      console.warn('加载儿童列表失败:', e);
    }
  }

  async function submitAdd() {
    const childId = document.getElementById('addChildId').value;
    const question = document.getElementById('addQuestion').value.trim();

    if (!childId) {
      showToast('请选择儿童', 'error');
      return;
    }
    if (!question) {
      showToast('请输入题目内容', 'error');
      return;
    }

    const subjectValue = parseInt(document.getElementById('addSubject').value, 10);
    const answerText = document.getElementById('addAnswer').value.trim();
    const knowledge = document.getElementById('addKnowledge').value.trim();
    // 字段对齐后端 POST /api/wrong-questions：
    //   { child_id, subject_id, content: { question }, answer: [正确答案], explanation? }
    // 原先发的是 question/subject/correct_answer/knowledge_point，后端一个都读不到（接口报 400）。
    // 「知识点」后端暂无对应字段，先存入 explanation 保留用户输入。
    const body = {
      child_id: Number(childId),
      subject_id: Number.isNaN(subjectValue) ? null : subjectValue,
      content: { question },
      answer: [answerText || '待补充'],
    };
    if (knowledge) body.explanation = knowledge;

    try {
      showLoading('添加中...');
      await api.post('/wrong-questions', body);
      hideLoading();
      showToast('错题添加成功', 'success');
      closeModal();
      loadList();
    } catch (error) {
      hideLoading();
      showToast(error.message || '添加失败', 'error');
      console.error('新增错题失败:', error);
    }
  }

  // ---------- 导出 CSV ----------
  function exportCSV() {
    // 直接通过浏览器请求下载（携带 token 通过 cookie 或忽略，简单方案用 window.open）
    // 由于 API 需要 Authorization 头，这里用 fetch 获取后转 Blob 下载
    (async () => {
      try {
        showLoading('导出中...');
        const token = auth.getToken();
        const url = (window.API_BASE || '/api') + '/wrong-questions/export';
        const resp = await fetch(url, {
          method: 'GET',
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!resp.ok) throw new Error('导出失败 (' + resp.status + ')');
        const blob = await resp.blob();
        hideLoading();

        // 触发下载
        const downloadUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = downloadUrl;
        a.download = `错题记录_${getToday()}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(downloadUrl);
        showToast('导出成功', 'success');
      } catch (error) {
        hideLoading();
        showToast(error.message || '导出失败', 'error');
        console.error('导出 CSV 失败:', error);
      }
    })();
  }
})();

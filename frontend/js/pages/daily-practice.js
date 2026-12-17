/**
 * 每日一练页面逻辑 daily-practice.js
 * 米奇学习大闯关
 *
 * 功能流程：
 * 1. 加载科目列表 → 选择科目
 * 2. 选择难度（基础/挑战）
 * 3. 开始答题：渲染题目（单选/判断/填空）→ 提交 → 显示结果 → 下一题
 * 4. 全部完成后展示总结
 */


(function () {
  'use strict';

  /* ============================================================
     科目配置（前端预设5个科目，配颜色和SVG图标）
     ============================================================ */
  const SUBJECTS = [
    {
      id: 2,
      name: '语文',
      desc: '阅读与写作',
      color: 'blue',
      icon: '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#5DC7F5" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/></svg>',
    },
    {
      id: 1,
      name: '数学',
      desc: '计算与逻辑',
      color: 'green',
      icon: '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#7DDBA8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/></svg>',
    },
    {
      id: 3,
      name: '英语',
      desc: '词汇与语法',
      color: 'orange',
      icon: '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#FF8A65" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>',
    },
    {
      id: 4,
      name: '科学',
      desc: '探索与发现',
      color: 'yellow',
      icon: '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#F57F17" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 2v7.31"/><path d="M14 9.3V2"/><path d="M8.5 2h7"/><path d="M14 9.3a6.5 6.5 0 1 1-4 0"/><path d="M5.58 16.5h12.85"/></svg>',
    },
    {
      id: 5,
      name: '思维训练',
      desc: '思维与逻辑',
      color: 'purple',
      icon: '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#B39DDB" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>',
    },
  ];

  /* ============================================================
     状态变量
     ============================================================ */
  const state = {
    selectedSubject: null,    // 当前选中科目对象
    selectedUnit: null,       // 当前选中单元（人教版单元 topic_id）
    questions: [],            // 题目列表
    currentIndex: 0,          // 当前题目索引
    score: 0,                 // 已得分数
    correctCount: 0,          // 答对题数
    answeredCount: 0,         // 已答题数
    isAnswered: false,        // 当前题是否已作答
    selectedAnswer: null,     // 用户选择的答案
    seenQuestionIds: [],      // 本组会话已答过的题目 ID（换组时排除，避免重复）
  };

  /* ============================================================
     DOM 元素引用
     ============================================================ */
  const el = {
    stageSubject: document.getElementById('stageSubject'),
    stageDifficulty: document.getElementById('stageDifficulty'),
    stageQuiz: document.getElementById('stageQuiz'),
    subjectGrid: document.getElementById('subjectGrid'),
    backToSubject: document.getElementById('backToSubject'),
    backToDifficulty: document.getElementById('backToDifficulty'),
    quizCard: document.getElementById('quizCard'),
    quizProgressText: document.getElementById('quizProgressText'),
    quizScoreText: document.getElementById('quizScoreText'),
    quizProgressBar: document.getElementById('quizProgressBar'),
  };

  /* ============================================================
     工具函数
     ============================================================ */

  /**
   * HTML 转义（使用 helpers 中的方法，兜底实现）
   */
  function esc(str) {
    if (window.helpers && helpers.escapeHtml) return helpers.escapeHtml(str);
    if (str == null) return '';
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /**
   * 显示指定阶段，隐藏其他
   * @param {string} stage - 'subject' | 'difficulty' | 'quiz'
   */
  function showStage(stage) {
    el.stageSubject.classList.add('hidden');
    el.stageDifficulty.classList.add('hidden');
    el.stageQuiz.classList.add('hidden');
    if (stage === 'subject') el.stageSubject.classList.remove('hidden');
    else if (stage === 'difficulty') el.stageDifficulty.classList.remove('hidden');
    else if (stage === 'quiz') el.stageQuiz.classList.remove('hidden');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    // 回到科目选择时刷新今日练习数据（刚答完一组，数字要跟着变）
    if (stage === 'subject') loadTodayReport();
  }

  /* ============================================================
     今日练习 hero（批次3）
     数据来自 GET /reports/daily（儿童只能看自己），失败时 hero 保持 hidden。
     产品里没有「每日目标题数」设置，所以进度条用正确率，不编造目标。
     ============================================================ */
  let todayReport = null;
  // 家长设置的每日答题目标（GET /reports/settings）；没设置就是 null，hero 退回用正确率
  let dailyGoal = null;
  // 家长设置的每日学习时长上限（分钟）；没设置就是 null，hero 只显示已学时长
  let studyTimeLimit = null;

  async function loadSettings() {
    try {
      const res = await api.get('/reports/settings');
      const s = (res && res.settings) || {};
      const goal = Number(s.daily_goal);
      dailyGoal = Number.isInteger(goal) && goal > 0 ? goal : null;
      const limit = Number(s.study_time_limit);
      studyTimeLimit = Number.isInteger(limit) && limit > 0 ? limit : null;
    } catch (e) {
      dailyGoal = null;
      studyTimeLimit = null;
    }
    renderHero();
  }

  function dpHeroEls() {
    const root = document.getElementById('dpHero');
    if (!root) return null;
    return {
      root,
      ratio: document.getElementById('dpHeroRatio'),
      remain: document.getElementById('dpHeroRemain'),
      streak: document.getElementById('dpHeroStreak'),
      barWrap: document.getElementById('dpHeroBarWrap'),
      bar: document.getElementById('dpHeroBar'),
      count: document.getElementById('dpHeroCount'),
      rate: document.getElementById('dpHeroRate'),
      points: document.getElementById('dpHeroPoints'),
      pet: document.getElementById('dpHeroPet'),
    };
  }

  function renderHero() {
    const h = dpHeroEls();
    if (!h || !todayReport) return;
    if (window.auth && typeof auth.isParent === 'function' && auth.isParent()) {
      h.root.hidden = true;
      return;
    }

    const count = Number(todayReport.question_count || 0);
    const rate = Math.max(0, Math.min(100, Number(todayReport.correct_rate || 0)));
    const minutes = Number(todayReport.study_time || 0);
    const points = Number(todayReport.points || 0);
    const hasGoal = Number.isInteger(dailyGoal) && dailyGoal > 0;
    // 有目标就按「已答 / 目标」算进度；没设置目标时退回用正确率，不编造目标
    const pct = hasGoal ? Math.min(100, Math.round((count / dailyGoal) * 100)) : rate;
    // 家长设了每日学习时长上限：显示「已学/上限」，超限时给文字提醒（时长是估算值，不阻断练习）
    const hasLimit = Number.isInteger(studyTimeLimit) && studyTimeLimit > 0;
    const overLimit = hasLimit && minutes > studyTimeLimit;

    h.ratio.textContent = hasGoal ? `${count}/${dailyGoal} 题` : `${count} 题`;
    // 固定模板 + 数字，不含用户输入；innerHTML 只为保留 <b> 强调
    h.remain.innerHTML = count === 0
      ? (hasGoal ? `今日目标 <b>${dailyGoal}</b> 题，选一个科目开始吧` : '今天还没开始练习，选一个科目吧')
      : hasGoal
        ? (count >= dailyGoal ? '今日目标已达成，太棒了！' : `还差 <b>${dailyGoal - count}</b> 题达成今日目标`)
        : `正确率 <b>${rate}%</b>，继续加油`;
    if (overLimit) {
      h.remain.innerHTML += ` · 已超过学习时长上限 <b>${studyTimeLimit}</b> 分钟，注意休息`;
    }
    h.bar.style.width = `${pct}%`;
    h.barWrap.setAttribute('aria-valuenow', String(pct));
    h.barWrap.setAttribute('aria-label', hasGoal ? '今日答题目标进度' : '今日正确率');
    h.count.textContent = count;
    h.rate.textContent = `${rate}%`;
    h.points.textContent = `+${points}`;
    if (minutes > 0 || hasLimit) {
      h.streak.hidden = false;
      h.streak.textContent = hasLimit ? `学习 ${minutes}/${studyTimeLimit} 分钟` : `学习 ${minutes} 分钟`;
      h.streak.classList.toggle('is-over', overLimit);
      h.streak.title = overLimit ? `已超过家长设置的每日学习时长上限（${studyTimeLimit} 分钟）` : '';
    } else {
      h.streak.hidden = true;
    }
    h.root.hidden = false;
  }

  async function loadTodayReport() {
    if (window.auth && typeof auth.isParent === 'function' && auth.isParent()) return;
    try {
      const res = await api.get('/reports/daily');
      todayReport = (res && (res.report || (res.data && res.data.report))) || res || null;
      renderHero();
    } catch (e) {
      /* 静默：拿不到报告就不显示 hero，不影响答题 */
    }
  }

  /* ============================================================
     阶段1：渲染科目选择
     ============================================================ */

  /**
   * 渲染科目卡片网格
   */
  function renderSubjects() {
    const html = SUBJECTS.map((subject) => `
      <button type="button" class="subject-card" data-color="${subject.color}" data-subject-id="${subject.id}">
        <span class="subject-icon-wrap">
          ${subject.icon}
        </span>
        <span class="subject-name">${esc(subject.name)}</span>
        <span class="subject-desc">${esc(subject.desc)}</span>
        <span class="sr-only">，开始练习</span>
      </button>
    `).join('');

    el.subjectGrid.innerHTML = html;

    // 绑定点击事件
    el.subjectGrid.querySelectorAll('.subject-card').forEach((card) => {
      card.addEventListener('click', () => {
        const subjectId = parseInt(card.dataset.subjectId, 10);
        const subject = SUBJECTS.find((s) => s.id === subjectId);
        if (subject) {
          selectSubject(subject);
        }
      });
    });
  }

  /**
   * 选择科目，进入难度选择阶段
   * @param {Object} subject - 科目对象
   */
  function selectSubject(subject) {
    state.selectedSubject = subject;
    // 新科目 = 全新会话，清空已答记录
    state.seenQuestionIds = [];
    showStage('difficulty');
    loadUnits();
  }

  /* ============================================================
     阶段2：单元选择（人教版教材单元）
     ============================================================ */

  /** 加载当前科目+孩子年级的单元列表并渲染（按上下册分组） */
  async function loadUnits() {
    const grid = document.getElementById('unitGrid');
    if (!grid) return;
    grid.innerHTML = '<p class="dp-empty" role="status">正在加载学习单元…</p>';
    try {
      const gradeLevel = (window.auth && auth.getUser && auth.getUser()) ? auth.getUser().grade_level : null;
      const params = { subject_id: state.selectedSubject.id };
      if (gradeLevel) params.grade_level = gradeLevel;
      let res = await api.get('/questions/topics', params);
      let topics = (res && (res.topics || res.data?.topics)) || [];
      // 该年级暂无单元 → 降级为不限年级（显示该科目全部单元）
      if (!topics.length && gradeLevel) {
        res = await api.get('/questions/topics', { subject_id: state.selectedSubject.id });
        topics = (res && (res.topics || res.data?.topics)) || [];
      }
      // 按 id 去重（防止数据重复导致单元重复显示）
      const seenIds = new Set();
      topics = topics.filter((t) => {
        if (seenIds.has(t.id)) return false;
        seenIds.add(t.id);
        return true;
      });
      if (!topics.length) {
        grid.innerHTML = '<div class="dp-empty"><p>这个科目还没有可练习的单元。</p><button type="button" class="btn-secondary ui-empty-action" id="chooseOtherSubject">换个科目</button></div>';
        document.getElementById('chooseOtherSubject')?.addEventListener('click', () => showStage('subject'));
        return;
      }
      const upper = topics.filter((t) => t.semester === 1);
      const lower = topics.filter((t) => t.semester === 2);
      const renderGroup = (title, list) => {
        if (!list.length) return '';
        return `
          <h3 class="unit-group-title">${title}</h3>
          <div class="difficulty-grid">
            ${list.map((t) => `
              <button type="button" class="unit-card" data-topic-id="${t.id}">
                <span class="unit-card-title">第${t.unit_no}单元</span>
                <span class="unit-card-name">${esc(t.name)}</span>
              </button>
            `).join('')}
          </div>`;
      };
      grid.innerHTML = renderGroup('📗 上册', upper) + renderGroup('📘 下册', lower);
      grid.querySelectorAll('[data-topic-id]').forEach((btn) => {
        btn.addEventListener('click', () => selectUnit(parseInt(btn.dataset.topicId, 10)));
      });
    } catch (e) {
      grid.innerHTML = '<div class="dp-empty"><p>学习单元加载失败，请再试一次。</p><button type="button" class="btn-secondary ui-empty-action" id="retryUnits">重新加载</button></div>';
      document.getElementById('retryUnits')?.addEventListener('click', loadUnits);
    }
  }

  /**
   * 选择单元，开始加载题目
   * @param {number} topicId - 单元 ID
   */
  async function selectUnit(topicId) {
    state.selectedUnit = topicId;
    showStage('quiz');

    // 显示骨架屏
    renderQuizSkeleton();

    try {
      // GET /api/questions?subject_id=&topic_id=&limit=10&random=true
      const params = {
        subject_id: state.selectedSubject.id,
        topic_id: topicId,
        limit: 10,
        random: true,
        // 只出可答题题型（选择题/填空题/判断题），排除连线/阅读理解
        types: 'single_choice,fill_blank,true_false',
      };
      // 已选具体单元，不按年级过滤（单元题目已确定）
      // 换组时排除本组会话已答过的题，避免重复出题/重复提交400
      if (state.seenQuestionIds.length > 0) {
        params.exclude_ids = state.seenQuestionIds.join(',');
      }

      const res = await api.get('/questions', params);

      // 兼容返回格式：可能是数组或 { questions: [...] } 或 { data: [...] }
      let questions = [];
      if (Array.isArray(res)) {
        questions = res;
      } else if (res && Array.isArray(res.questions)) {
        questions = res.questions;
      } else if (res && Array.isArray(res.data)) {
        questions = res.data;
      } else if (res && res.data && Array.isArray(res.data.questions)) {
        questions = res.data.questions;
      }

      if (questions.length === 0) {
        // 没有题目，显示空状态
        showQuizEmpty();
        return;
      }

      // 初始化答题状态
      state.questions = questions;
      state.currentIndex = 0;
      state.score = 0;
      state.correctCount = 0;
      state.answeredCount = 0;

      // 渲染第一题
      renderQuestion();
    } catch (error) {
      showQuizError(error, () => selectUnit(topicId));
    }
  }

  /* ============================================================
     阶段3：答题逻辑
     ============================================================ */

  /**
   * 更新进度条
   */
  function updateProgress() {
    const total = state.questions.length;
    const current = state.currentIndex + 1;
    const progress = helpers.percentage(state.answeredCount, total);

    el.quizProgressText.textContent = `第 ${current} / ${total} 题`;
    el.quizScoreText.textContent = `答对 ${state.correctCount} 题 · 已答 ${state.answeredCount} 题`;
    el.quizProgressBar.style.width = `${progress}%`;
    const progressEl = document.getElementById('quizProgress');
    if (progressEl) {
      progressEl.setAttribute('aria-valuenow', String(progress));
      progressEl.setAttribute('aria-valuetext', `已完成 ${state.answeredCount} 题，共 ${total} 题`);
    }
  }

  /**
   * 渲染题目骨架屏
   */
  function renderQuizSkeleton() {
    el.quizCard.innerHTML = `
      <div class="skeleton skeleton-line" style="width:80px;height:24px;border-radius:12px;"></div>
      <div class="skeleton skeleton-line" style="width:100%;height:48px;margin-top:16px;"></div>
      <div class="skeleton skeleton-line" style="width:100%;height:56px;"></div>
      <div class="skeleton skeleton-line" style="width:100%;height:56px;"></div>
      <div class="skeleton skeleton-line" style="width:100%;height:56px;"></div>
      <div class="skeleton skeleton-line" style="width:100%;height:56px;"></div>
    `;
    el.quizProgressText.textContent = '加载中...';
    el.quizScoreText.textContent = '';
    el.quizProgressBar.style.width = '0%';
  }

  /**
   * 显示题目加载错误
   */
  function showQuizError(error, onRetry) {
    const msg = (error && error.message) ? error.message : '题目加载失败';
    if (window.ui && ui.showError) {
      ui.showError(el.quizCard, msg, onRetry);
    } else {
      el.quizCard.innerHTML = `<p class="text-danger" style="text-align:center;">${esc(msg)}</p>`;
    }
  }

  /**
   * 显示无题目空状态
   */
  function showQuizEmpty() {
    if (window.ui && ui.showEmpty) {
      ui.showEmpty(el.quizCard, '这个单元暂时没有题目，换个科目试试吧！', '换个科目', () => showStage('subject'));
    } else {
      el.quizCard.innerHTML = `<p class="text-light" style="text-align:center;">该科目暂时没有题目，换个科目试试吧！</p>`;
    }
  }

  /**
   * 渲染当前题目
   */
  function renderQuestion() {
    const question = state.questions[state.currentIndex];
    state.isAnswered = false;
    state.selectedAnswer = null;

    updateProgress();

    // 根据题型渲染
    const type = question.type || question.question_type || 'single_choice';
    let typeLabel = '单选题';
    let typeClass = '';

    if (type === 'true_false') {
      typeLabel = '判断题';
      typeClass = 'tag-true-false';
    } else if (type === 'fill_blank' || type === 'fill_blank') {
      typeLabel = '填空题';
      typeClass = 'tag-fill-blank';
    }

    // 题目内容（兼容 content 为对象的情况：{ question, options, ... }）
    const rawQuestion = question.question || question.content || question.title || '';
    const contentObj = (typeof question.content === 'object' && question.content !== null) ? question.content : {};
    const questionText = typeof rawQuestion === 'object'
      ? (rawQuestion.question || rawQuestion.text || JSON.stringify(rawQuestion))
      : rawQuestion;
    // 选项数据（兼容顶层 + content 嵌套两种结构）
    let options = question.options || question.choices || contentObj.options || contentObj.choices || [];
    // 兼容选项为对象数组或字符串数组
    const normalizedOptions = options.map((opt, idx) => {
      if (typeof opt === 'string') {
        return { label: String.fromCharCode(65 + idx), text: opt };
      }
      return {
        label: opt.label || opt.key || String.fromCharCode(65 + idx),
        text: opt.text || opt.content || opt.value || '',
      };
    });

    let optionsHtml = '';

    if (type === 'true_false') {
      // 判断题：两个大按钮
      optionsHtml = `
        <div class="quiz-true-false">
          <button class="quiz-tf-btn tf-true" data-answer="true">
            <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M8 12l3 3 5-6"/></svg>
            <span>正确</span>
          </button>
          <button class="quiz-tf-btn tf-false" data-answer="false">
            <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
            <span>错误</span>
          </button>
        </div>
      `;
    } else if (type === 'fill_blank') {
      // 填空题：按题目中的 ___ 数量渲染多个输入框（多空题）
      const blankCount = Math.max(1, (questionText.match(/_{3,}|＿{3,}/g) || []).length);
      const inputsHtml = Array.from({ length: blankCount }, (_, i) => `
        <input type="text" class="quiz-fill-input" id="fillInput_${i}"
               placeholder="${blankCount > 1 ? `第${i + 1}个空` : '请输入你的答案...'}" autocomplete="off">
      `).join('');
      optionsHtml = `
        <div class="quiz-fill-wrap">
          ${inputsHtml}
        </div>
      `;
    } else {
      // 单选题：选项列表
      optionsHtml = `
        <div class="quiz-options">
          ${normalizedOptions.map((opt) => `
            <button class="quiz-option" data-answer="${esc(opt.label)}">
              <span class="quiz-option-label">${esc(opt.label)}</span>
              <span class="quiz-option-text">${esc(opt.text)}</span>
            </button>
          `).join('')}
        </div>
      `;
    }

    el.quizCard.innerHTML = `
      <span class="quiz-type-tag ${typeClass}">${typeLabel}</span>
      <div class="quiz-question">${esc(questionText)}</div>
      ${optionsHtml}
      <div class="quiz-actions">
        <button class="btn-primary" id="submitBtn" disabled>提交答案</button>
      </div>
      <div id="resultArea" aria-live="polite"></div>
    `;

    // 绑定选项交互
    bindOptionEvents(type);
  }

  /**
   * 绑定选项选择事件
   * @param {string} type - 题型
   */
  function bindOptionEvents(type) {
    const submitBtn = document.getElementById('submitBtn');
    if (!submitBtn) return;

    if (type === 'true_false') {
      // 判断题
      document.querySelectorAll('.quiz-tf-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (state.isAnswered) return;
          document.querySelectorAll('.quiz-tf-btn').forEach((b) => {
            b.classList.remove('selected');
            b.setAttribute('aria-pressed', 'false');
          });
          btn.classList.add('selected');
          btn.setAttribute('aria-pressed', 'true');
          state.selectedAnswer = btn.dataset.answer === 'true';
          submitBtn.disabled = false;
        });
      });
    } else if (type === 'fill_blank') {
      // 填空题：多个输入框，全部填写后启用提交；答案收集为数组
      const inputs = document.querySelectorAll('.quiz-fill-input');
      const collectAnswers = () => {
        const values = [...inputs].map((i) => i.value.trim());
        return values;
      };
      const checkFilled = () => {
        const values = collectAnswers();
        const filled = values.every((v) => v !== '');
        if (filled) {
          state.selectedAnswer = values;
          submitBtn.disabled = false;
        } else {
          state.selectedAnswer = null;
          submitBtn.disabled = true;
        }
      };
      inputs.forEach((input) => {
        input.addEventListener('input', () => {
          if (state.isAnswered) return;
          checkFilled();
        });
        // 回车跳到下一个输入框或提交
        input.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && !state.isAnswered) {
            if (!submitBtn.disabled) {
              submitBtn.click();
            } else {
              const idx = [...inputs].indexOf(input);
              const next = inputs[idx + 1];
              if (next) next.focus();
            }
          }
        });
      });
    } else {
      // 单选题
      document.querySelectorAll('.quiz-option').forEach((opt) => {
        opt.addEventListener('click', () => {
          if (state.isAnswered) return;
          document.querySelectorAll('.quiz-option').forEach((o) => {
            o.classList.remove('selected');
            o.setAttribute('aria-pressed', 'false');
          });
          opt.classList.add('selected');
          opt.setAttribute('aria-pressed', 'true');
          state.selectedAnswer = opt.dataset.answer;
          submitBtn.disabled = false;
        });
      });
    }

    // 提交按钮
    submitBtn.addEventListener('click', submitAnswer);
  }

  /**
   * 提交答案
   */
  async function submitAnswer() {
    if (state.isAnswered || state.selectedAnswer === null || state.selectedAnswer === '') {
      showToast('请先选择答案', 'info');
      return;
    }

    const submitBtn = document.getElementById('submitBtn');
    submitBtn.disabled = true;
    submitBtn.textContent = '提交中...';

    const question = state.questions[state.currentIndex];

    try {
      // 调用后端提交答案
      // POST /api/questions/:id/submit  body: { answer }
      const res = await api.post(`/questions/${question.id}/submit`, {
        answer: state.selectedAnswer,
      });

      // 响应：{ is_correct, correct_answer, explanation, points_earned, total_points }
      const isCorrect = res.is_correct || res.correct || false;
      const correctAnswer = res.correct_answer || res.correctAnswer || '';
      const explanation = res.explanation || res.analysis || '暂无解析';
      const pointsEarned = res.points_earned != null ? res.points_earned : (res.points || 0);
      const totalPoints = res.total_points != null ? res.total_points : null;

      // 标记已作答
      state.isAnswered = true;
      state.answeredCount++;
      // 记录本题 ID（换组时排除）
      if (!state.seenQuestionIds.includes(question.id)) {
        state.seenQuestionIds.push(question.id);
      }
      if (isCorrect) {
        state.correctCount++;
        state.score += pointsEarned;
      }

      // 更新进度
      updateProgress();

      // 禁用所有选项
      disableAllOptions();

      // 高亮正确/错误选项
      highlightOptions(state.selectedAnswer, correctAnswer, isCorrect);

      // 显示结果
      renderResult(isCorrect, correctAnswer, explanation, pointsEarned);

      // 更新导航栏积分
      if (totalPoints != null && window.auth) {
        auth.updateUser({ points: totalPoints });
        // 刷新导航栏
        if (window.renderNav) renderNav({ container: '#nav-container' });
      }

      // 更换按钮为"下一题"
      const isLast = state.currentIndex >= state.questions.length - 1;
      submitBtn.textContent = isLast ? '查看总结' : '下一题';
      submitBtn.disabled = false;
      submitBtn.removeEventListener('click', submitAnswer);
      submitBtn.addEventListener('click', goNext);
    } catch (error) {
      showToast(error.message || '提交失败，请重试', 'error');
      submitBtn.disabled = false;
      submitBtn.textContent = '提交答案';
    }
  }

  /**
   * 禁用所有选项
   */
  function disableAllOptions() {
    document.querySelectorAll('.quiz-option').forEach((o) => {
      o.classList.add('disabled');
      o.style.pointerEvents = 'none';
    });
    document.querySelectorAll('.quiz-tf-btn').forEach((b) => {
      b.classList.add('disabled');
      b.style.pointerEvents = 'none';
    });
    document.querySelectorAll('.quiz-fill-input').forEach((input) => { input.disabled = true; });
  }

  /**
   * 高亮正确和错误选项
   * @param {*} userAnswer - 用户答案
   * @param {*} correctAnswer - 正确答案
   * @param {boolean} isCorrect - 是否答对
   */
  function highlightOptions(userAnswer, correctAnswer, isCorrect) {
    const type = state.questions[state.currentIndex].type || 'single_choice';

    if (type === 'true_false') {
      // 判断题高亮
      document.querySelectorAll('.quiz-tf-btn').forEach((btn) => {
        const ans = btn.dataset.answer === 'true';
        if (ans === correctAnswer || String(ans) === String(correctAnswer)) {
          btn.classList.add('correct');
        }
        if (!isCorrect && ans === userAnswer) {
          btn.classList.add('wrong');
        }
      });
    } else if (type === 'fill_blank') {
      // 填空题不高亮选项
      return;
    } else {
      // 单选题高亮（correctAnswer 可能是 label/下标/选项文本，统一映射到选项）
      const optEls = [...document.querySelectorAll('.quiz-option')];
      const optTexts = optEls.map((o) => (o.querySelector('.quiz-option-text')?.textContent || '').trim());
      let correctLabel = String(correctAnswer);
      // 若 correctAnswer 不是 label（如 "4"/下标），映射到对应选项的 label
      if (!optEls.some((o) => o.dataset.answer === correctLabel)) {
        const textIdx = optTexts.findIndex((t) => t === correctLabel);
        if (textIdx >= 0) correctLabel = optEls[textIdx].dataset.answer;
        else if (typeof correctAnswer === 'number' && optEls[correctAnswer]) correctLabel = optEls[correctAnswer].dataset.answer;
      }
      optEls.forEach((opt) => {
        const ans = opt.dataset.answer;
        // 正确答案标绿
        if (ans === correctLabel) {
          opt.classList.add('correct');
          opt.querySelector('.quiz-option-label').insertAdjacentHTML('afterend',
            '<svg class="quiz-option-icon" aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg><span class="quiz-option-result-label">正确答案</span>'
          );
        }
        // 用户答错的选项标红
        if (!isCorrect && ans === userAnswer) {
          opt.classList.add('wrong');
          opt.querySelector('.quiz-option-label').insertAdjacentHTML('afterend',
            '<svg class="quiz-option-icon" aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z"/></svg><span class="quiz-option-result-label">你的答案</span>'
          );
        }
      });
    }
  }

  /**
   * 渲染答题结果
   */
  function renderResult(isCorrect, correctAnswer, explanation, pointsEarned) {
    const resultArea = document.getElementById('resultArea');
    const correctIcon = '<svg class="result-icon" aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/></svg>';
    const wrongIcon = '<svg class="result-icon" aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/></svg>';

    // 填空题需要显示正确答案
    const type = state.questions[state.currentIndex].type || 'single_choice';
    let answerHtml = '';
    if (!isCorrect && correctAnswer && type === 'fill_blank') {
      answerHtml = `<div class="result-answer">正确答案：<strong>${esc(String(correctAnswer))}</strong></div>`;
    }

    resultArea.innerHTML = `
      <div class="quiz-result ${isCorrect ? 'result-correct' : 'result-wrong'}" role="status">
        <div class="result-header">
          ${isCorrect ? correctIcon : wrongIcon}
          <span class="result-title">${isCorrect ? '回答正确！' : '回答错误，看看正确答案'}</span>
        </div>
        ${answerHtml}
        <div class="result-explanation">
          <span class="result-explanation-label">解析</span>
          ${esc(explanation)}
        </div>
        <div class="result-points ${pointsEarned > 0 ? '' : 'zero'}">
          <span aria-hidden="true">★</span>
          ${pointsEarned > 0 ? `本题获得 ${pointsEarned} 积分` : '本题未获得积分，继续加油'}
        </div>
      </div>
    `;
  }

  /**
   * 下一题或查看总结
   */
  function goNext() {
    if (state.currentIndex >= state.questions.length - 1) {
      // 全部完成，展示总结
      renderSummary();
    } else {
      state.currentIndex++;
      renderQuestion();
    }
  }

  /**
   * 渲染答题总结
   */
  function renderSummary() {
    showStage('quiz');
    // 答完一组后刷新今日练习数据
    loadTodayReport();
    el.stageQuiz.innerHTML = `
      <div class="quiz-summary">
        <div class="quiz-summary-pet pet-sprite-container" id="summaryPet"></div>
        <h2 class="quiz-summary-title">${getSummaryTitle()}</h2>
        <div class="quiz-summary-score">答对 ${state.correctCount} 题</div>
        <div class="quiz-summary-stats">
          <div class="summary-stat">
            <div class="summary-stat-num">${state.correctCount}</div>
            <div class="summary-stat-label">答对</div>
          </div>
          <div class="summary-stat">
            <div class="summary-stat-num">${state.questions.length - state.correctCount}</div>
            <div class="summary-stat-label">答错</div>
          </div>
          <div class="summary-stat">
            <div class="summary-stat-num">${helpers.percentage(state.correctCount, state.questions.length)}%</div>
            <div class="summary-stat-label">正确率</div>
          </div>
        </div>
        <div class="quiz-summary-actions">
          <button type="button" class="btn-secondary" id="changeSubjectBtn">换个科目</button>
          <button type="button" class="btn-primary" id="retryBtn">再练一组</button>
        </div>
      </div>
    `;

    // 根据成绩展示不同状态的宠物
    const petState = state.correctCount >= state.questions.length * 0.6 ? 'happy' : 'idle';
    const petEl = document.getElementById('summaryPet');
    if (petEl && window.renderPetSprite) {
      petEl.innerHTML = renderPetSprite(petState, { size: 120 });
    }

    document.getElementById('retryBtn').addEventListener('click', () => {
      // 重新加载当前阶段
      el.stageQuiz.innerHTML = `
        <button class="dp-back-btn" id="backToDifficulty2">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="19" y1="12" x2="5" y2="12"/>
            <polyline points="12 19 5 12 12 5"/>
          </svg>
          返回选择单元
        </button>
        <div class="quiz-progress-wrapper">
          <div class="quiz-progress-info">
            <span id="quizProgressText">第 1 题</span>
            <span id="quizScoreText">已得 0 分</span>
          </div>
          <div class="progress-bar">
            <div class="progress-bar-fill striped" id="quizProgressBar" style="width:0%;"></div>
          </div>
        </div>
        <div class="quiz-card" id="quizCard"></div>
      `;
      // 重新绑定 DOM 引用
      el.quizCard = document.getElementById('quizCard');
      el.quizProgressText = document.getElementById('quizProgressText');
      el.quizScoreText = document.getElementById('quizScoreText');
      el.quizProgressBar = document.getElementById('quizProgressBar');
      document.getElementById('backToDifficulty2').addEventListener('click', () => showStage('difficulty'));
      selectUnit(state.selectedUnit);
    });

    document.getElementById('changeSubjectBtn').addEventListener('click', () => {
      // 重置并回到科目选择
      resetToSubjectStage();
    });
  }

  /**
   * 根据成绩获取总结标题
   */
  function getSummaryTitle() {
    const rate = helpers.percentage(state.correctCount, state.questions.length);
    if (rate === 100) return '全部答对，太棒了！🎉';
    if (rate >= 80) return '表现优秀，继续保持！';
    if (rate >= 60) return '不错哦，再接再厉！';
    if (rate >= 40) return '还需努力，加油！';
    return '别灰心，多练习就会进步！';
  }

  /**
   * 重置到科目选择阶段
   */
  function resetToSubjectStage() {
    // 恢复 stageQuiz 的原始 HTML
    el.stageQuiz.innerHTML = `
      <button class="dp-back-btn" id="backToDifficulty">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <line x1="19" y1="12" x2="5" y2="12"/>
          <polyline points="12 19 5 12 12 5"/>
        </svg>
        返回选择单元
      </button>
      <div class="quiz-progress-wrapper">
        <div class="quiz-progress-info">
          <span id="quizProgressText">第 1 题</span>
          <span id="quizScoreText">已得 0 分</span>
        </div>
        <div class="progress-bar">
          <div class="progress-bar-fill striped" id="quizProgressBar" style="width:0%;"></div>
        </div>
      </div>
      <div class="quiz-card" id="quizCard"></div>
    `;
    // 重新绑定 DOM
    el.quizCard = document.getElementById('quizCard');
    el.quizProgressText = document.getElementById('quizProgressText');
    el.quizScoreText = document.getElementById('quizScoreText');
    el.quizProgressBar = document.getElementById('quizProgressBar');
    el.backToDifficulty = document.getElementById('backToDifficulty');
    if (el.backToDifficulty) {
      el.backToDifficulty.addEventListener('click', () => showStage('difficulty'));
    }
    showStage('subject');
  }

  /* ============================================================
     初始化
     ============================================================ */

  function init() {
    // 登录校验
    if (!auth.requireAuth()) return;

    // 渲染导航栏
    renderNav({ container: '#nav-container' });

    // 渲染科目选择
    renderSubjects();

    // 科目中文名以服务端 subjects 表为准（失败时沿用上面与库一致的本地兜底名）
    if (window.subjectCatalog) {
      subjectCatalog.load().then((list) => {
        const idMap = subjectCatalog.toIdMap(list);
        SUBJECTS.forEach((s) => { if (idMap[s.id]) s.name = idMap[s.id].name; });
        renderSubjects();
      }).catch(() => {});
    }

    // 今日练习 hero（仅儿童端；失败静默）
    loadTodayReport();
    loadSettings();
    if (window.ui && typeof ui.loadHeroPet === 'function') {
      ui.loadHeroPet('#dpHeroPet');
    }

    // 返回按钮事件
    el.backToSubject.addEventListener('click', () => {
      showStage('subject');
    });

    el.backToDifficulty.addEventListener('click', () => {
      showStage('difficulty');
    });

    // 返回科目按钮
  }

  // DOM 加载完成后初始化
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

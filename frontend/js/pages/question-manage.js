// 题库管理页 question-manage.js
// 家长自行添加/删除题目（仅家长可访问）


(function () {
  'use strict';

  const $ = (sel) => document.querySelector(sel);

  /** 题型中文名 */
  const TYPE_NAMES = {
    single_choice: '单选题',
    true_false: '判断题',
    fill_blank: '填空题',
    // 数据库 schema 的 CHECK 还允许这四种历史题型；题库里若有存量数据，
    // 不补名称就会在卡片上直接显示英文原值（multiple_choice 之类）。
    matching: '连线题',
    reading: '阅读题',
    dictation: '听写题',
    speaking: '口语题',
  };

  /** 科目名（id → 名称）；页面初始化时以 GET /api/subjects 为准刷新 */
  const SUBJECT_NAMES = { 1: '数学', 2: '语文', 3: '英语', 4: '科学', 5: '思维训练' };

  /** 当前科目列表（[{ id, name }]），供筛选下拉与添加弹窗使用 */
  let subjectList = Object.keys(SUBJECT_NAMES).map((id) => ({ id: Number(id), name: SUBJECT_NAMES[id] }));

  /** 生成科目 <option>（value 为 subjects.id） */
  function subjectOptionsHtml() {
    return subjectList.map((s) => `<option value="${s.id}">${escapeHtml(s.name)}</option>`).join('');
  }

  /** 从 /api/subjects 刷新科目名与下拉选项（失败时保留上面的兜底短名） */
  async function refreshSubjects() {
    if (!window.subjectCatalog) return;
    try {
      const list = await subjectCatalog.load();
      if (!list.length) return;
      subjectList = list.map((s) => ({ id: s.id, name: s.name }));
      list.forEach((s) => { SUBJECT_NAMES[s.id] = s.name; });
      const filterSel = $('#filterSubject');
      if (filterSel) {
        const current = filterSel.value;
        filterSel.innerHTML = '<option value="">全部科目</option>' + subjectOptionsHtml();
        if (current) filterSel.value = current;
      }
      if (questions.length) renderQuestions();
    } catch (e) {
      // 兜底名已与库内一致，无需处理
    }
  }

  /** 当前题目列表 */
  let questions = [];

  document.addEventListener('DOMContentLoaded', init);

  function init() {
    if (!auth.requireAuth()) return;
    // 仅家长可访问
    const user = auth.getUser();
    if (user && user.role !== 'parent') {
      window.location.href = 'daily-practice.html';
      return;
    }
    renderNav({ container: '#nav-container' });
    bindEvents();
    refreshSubjects();
    loadTopics();
    loadQuestions();
  }

  function bindEvents() {
    $('#btnAddQuestion').addEventListener('click', showAddModal);
    $('#btnImportCsv').addEventListener('click', showImportModal);
    $('#filterSubject').addEventListener('change', () => { loadTopics(); loadQuestions(); });
    $('#filterGrade').addEventListener('change', () => { loadTopics(); loadQuestions(); });
    $('#filterDifficulty').addEventListener('change', loadQuestions);
    $('#filterTopic').addEventListener('change', loadQuestions);
  }

  /**
   * 加载题目列表（带筛选）
   */
  /** 加载单元列表（人教版单元，随科目/年级联动） */
  async function loadTopics() {
    try {
      const subject = $('#filterSubject').value;
      const grade = $('#filterGrade').value;
      const params = {};
      if (subject) params.subject_id = subject;
      if (grade) params.grade_level = grade;
      const res = await api.get('/questions/topics', params);
      const topics = (res && (res.topics || res.data?.topics)) || [];
      const sel = $('#filterTopic');
      const current = sel.value; // 保留当前选中
      sel.innerHTML = '<option value="">全部单元</option>' + topics.map((t) => {
        const label = t.unit_no ? `第${t.unit_no}单元·${t.name}` : t.name;
        return `<option value="${t.id}" ${String(t.id) === current ? 'selected' : ''}>${label}</option>`;
      }).join('');
    } catch (e) {
      console.error('加载单元失败', e);
    }
  }

  async function loadQuestions() {
    const grid = $('#questionGrid');
    grid.setAttribute('aria-busy', 'true');
    // 这里原本用 showEmpty 显示「正在加载题目…」，加载态套了空状态的皮
    ui.showLoadingState(grid, '正在加载题目…');
    try {
      const params = {};
      const subject = $('#filterSubject').value;
      const grade = $('#filterGrade').value;
      const diff = $('#filterDifficulty').value;
      const topic = $('#filterTopic').value;
      if (subject) params.subject_id = subject;
      if (grade) params.grade_level = grade;
      if (diff) params.difficulty = diff;
      if (topic) params.topic_id = topic;
      params.limit = 200;
      params.random = false;
      const res = await api.get('/questions', params);
      const data = res.data || res;
      questions = data.questions || (Array.isArray(data) ? data : []);
      grid.setAttribute('aria-busy', 'false');
      renderQuestions();
    } catch (error) {
      grid.setAttribute('aria-busy', 'false');
      ui.showError(grid, error.message || '题目加载失败', loadQuestions);
    }
  }

  /**
   * 渲染题目卡片
   */
  function renderQuestions() {
    const grid = $('#questionGrid');
    if (!questions.length) {
      ui.showEmpty(grid, '没有符合条件的题目，可添加一道新题目。', '添加题目', showAddModal);
      return;
    }
    grid.innerHTML = questions.map((q) => {
      const typeName = TYPE_NAMES[q.type] || q.type;
      const subjectName = SUBJECT_NAMES[q.subject_id] || '';
      const diffText = q.difficulty === 'challenge' ? '挑战' : '基础';
      // 题干（content 可能是对象）
      const content = q.content && typeof q.content === 'object' ? q.content : {};
      const questionText = content.question || q.question || '';
      const optionsHtml = Array.isArray(content.options) && content.options.length
        ? `<div class="qm-options">选项：${content.options.map((o) => escapeHtml(String(o))).join(' / ')}</div>`
        : '';
      // 答案展示
      let answerText = '';
      if (q.type === 'true_false') {
        answerText = q.answer === true || q.answer === 'true' ? '正确' : '错误';
      } else if (Array.isArray(q.answer)) {
        answerText = q.answer.join('，');
      } else {
        answerText = String(q.answer ?? '');
      }
      return `
        <div class="qm-card" data-id="${q.id}">
          <div class="qm-card-head">
            <span class="qm-type type-${q.type}">${typeName}</span>
            <span class="qm-diff diff-${q.difficulty}">${diffText}</span>
            <span class="qm-subject">${escapeHtml(subjectName)}</span>
            <span class="qm-grade">${q.grade_level} 年级</span>
            <span class="qm-points">${q.points} 分</span>
          </div>
          <div class="qm-question">${escapeHtml(questionText)}</div>
          ${optionsHtml}
          <div class="qm-answer">答案：${escapeHtml(answerText)}</div>
          ${q.explanation ? `<div class="qm-explanation">解析：${escapeHtml(q.explanation)}</div>` : ''}
          <div class="qm-actions">
            <button class="btn-danger" type="button" data-action="del" data-id="${q.id}">删除</button>
          </div>
        </div>
      `;
    }).join('');

    grid.querySelectorAll('[data-action="del"]').forEach((btn) => {
      btn.addEventListener('click', () => deleteQuestion(parseInt(btn.dataset.id, 10)));
    });
  }

  /**
   * 家长删除题目
   */
  async function deleteQuestion(questionId) {
    ui.showModal({
      title: '删除题目',
      content: '<p>确定删除这道题吗？删除后孩子练题不会再抽到。</p>',
      confirmText: '确认删除',
      danger: true,
      onConfirm: async () => {
        try {
          await api.del(`/questions/${questionId}`);
          ui.showToast('题目已删除', 'success');
          await loadQuestions();
        } catch (error) {
          ui.showToast(error.message || '删除失败', 'error');
        }
      },
    });
  }

  // 暴露渲染函数供弹窗类型切换使用
  window.QM = { loadQuestions, renderQuestions };

  /**
   * 显示添加题目弹窗
   */
  function showAddModal() {
    const formHtml = `
      <div class="qm-modal-scroll">
        <div class="qm-modal-grid">
          <div class="qm-modal-field"><label for="qSubject">科目</label><select class="input-field" id="qSubject">
            ${subjectOptionsHtml()}
          </select></div>
          <div class="qm-modal-field"><label for="qGrade">年级</label><select class="input-field" id="qGrade">
            <option value="1">一年级</option><option value="2" selected>二年级</option><option value="3">三年级</option><option value="4">四年级</option><option value="5">五年级</option><option value="6">六年级</option>
          </select></div>
          <div class="qm-modal-field"><label for="qDifficulty">难度</label><select class="input-field" id="qDifficulty"><option value="basic">基础（10分）</option><option value="challenge">挑战（20分）</option></select></div>
          <div class="qm-modal-field"><label for="qType">题型</label><select class="input-field" id="qType"><option value="single_choice">单选题</option><option value="true_false">判断题</option><option value="fill_blank">填空题</option></select></div>
        </div>
        <div class="qm-modal-field"><label for="qQuestion">题干</label><textarea class="input-field" id="qQuestion" rows="2" maxlength="500" placeholder="输入题目内容，如：2 + 3 = ?" required></textarea></div>
        <div id="qOptionsWrap">
          <span class="qm-option-label">选项</span>
          <div class="qm-options-inputs">
            <label class="qm-modal-field"><span class="field-help">选项 A</span><input type="text" class="input-field q-option" id="qOptionA" placeholder="选项 A"></label>
            <label class="qm-modal-field"><span class="field-help">选项 B</span><input type="text" class="input-field q-option" id="qOptionB" placeholder="选项 B"></label>
            <label class="qm-modal-field"><span class="field-help">选项 C</span><input type="text" class="input-field q-option" id="qOptionC" placeholder="选项 C"></label>
            <label class="qm-modal-field"><span class="field-help">选项 D</span><input type="text" class="input-field q-option" id="qOptionD" placeholder="选项 D"></label>
          </div>
        </div>
        <div id="qAnswerWrap" class="qm-modal-field">
          <label for="qAnswerSingle">正确答案</label>
          <select class="input-field qm-answer-field" id="qAnswerSingle"><option value="">请选择</option><option value="A">A</option><option value="B">B</option><option value="C">C</option><option value="D">D</option></select>
          <select class="input-field qm-answer-field" id="qAnswerTf" aria-label="正确答案" hidden><option value="true">正确</option><option value="false">错误</option></select>
          <input type="text" class="input-field qm-answer-field" id="qAnswerFill" aria-label="正确答案" placeholder="输入正确答案，如：7" hidden>
        </div>
        <div class="qm-modal-field"><label for="qExplanation">解析（选填）</label><textarea class="input-field" id="qExplanation" rows="2" maxlength="1000" placeholder="为什么是这个答案？"></textarea></div>
      </div>`;
    ui.showModal({ title: '添加题目', content: formHtml, confirmText: '保存题目', onConfirm: submitQuestion });
    $('#qType').addEventListener('change', onTypeChange);
    onTypeChange();
  }

  /**
   * 题型切换：动态显示选项/答案区域
   */
  function onTypeChange() {
    const type = $('#qType').value;
    $('#qOptionsWrap').hidden = type !== 'single_choice';
    $('#qAnswerSingle').hidden = type !== 'single_choice';
    $('#qAnswerTf').hidden = type !== 'true_false';
    $('#qAnswerFill').hidden = type !== 'fill_blank';
  }

  /**
   * 显示导入 CSV 弹窗
   */
  function showImportModal() {
    const formHtml = `
      <div class="qm-modal-scroll">
        <div class="qm-csv-help">
          <strong>CSV 格式</strong>（每行一题，表头可省略）：
          <code>科目,年级,难度,题型,题干,选项A,选项B,选项C,选项D,答案,解析
数学,2,basic,single_choice,"3+5=?",7,8,9,10,B,"凑十法"
语文,1,basic,true_false,"春天会下雪",错误,"常识题"
数学,2,challenge,fill_blank,"12-7=___",,,,,"5","退位减法"</code>
          <p>科目：数学/语文/英语/科学/思维训练 · 年级：1-6 · 难度：basic/挑战<br>题型：single_choice（单选）/true_false（判断）/fill_blank（填空）<br>单选答案填 A/B/C/D；判断填正确/错误；填空填答案文本。不填的选项列留空。</p>
        </div>
        <label class="qm-modal-field" for="csvText">CSV 内容<textarea class="input-field qm-csv-text" id="csvText" rows="10" placeholder="粘贴 CSV 内容..."></textarea></label>
        <div id="csvPreview" class="qm-csv-preview" role="status" aria-live="polite"></div>
      </div>`;
    showModal({
      title: '📥 导入题目 (CSV)',
      content: formHtml,
      confirmText: '开始导入',
      onConfirm: submitImport,
    });
    // 实时预览解析结果
    const ta = $('#csvText');
    if (ta) {
      ta.addEventListener('input', () => {
        const parsed = parseCsvRows(ta.value);
        $('#csvPreview').textContent = parsed.length ? `识别到 ${parsed.length} 行，点「开始导入」提交` : '';
      });
    }
  }

  /**
   * 解析 CSV 文本为行数组
   * 支持双引号包裹（含逗号/换行的字段）
   */
  function parseCsvRows(text) {
    if (!text || !text.trim()) return [];
    const lines = [];
    let field = '';
    let row = [];
    let inQuotes = false;
    const src = text.replace(/\r\n/g, '\n').trim();
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (inQuotes) {
        if (ch === '"') {
          if (src[i + 1] === '"') { field += '"'; i++; }
          else inQuotes = false;
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field.trim()); field = '';
      } else if (ch === '\n') {
        row.push(field.trim()); field = '';
        if (row.some((c) => c)) lines.push(row);
        row = [];
      } else {
        field += ch;
      }
    }
    row.push(field.trim());
    if (row.some((c) => c)) lines.push(row);
    return lines;
  }

  /**
   * 将 CSV 行转换为后端 API 题目结构
   * 行格式: 科目,年级,难度,题型,题干,选项A,选项B,选项C,选项D,答案,解析
   */
  function rowsToQuestions(rows) {
    // 兼容旧称：常识 → 思维训练（id 5）；库内旧全名同样接受
    const SUBJECT_MAP = {
      数学: 1, 语文: 2, 英语: 3, 科学: 4, 思维训练: 5,
      常识: 5, 科学启蒙: 4, 综合思维训练: 5,
      小学数学: 1, 小学语文: 2, 小学英语: 3,
    };
    const TYPE_MAP = { single_choice: 'single_choice', 单选: 'single_choice', 单选题: 'single_choice', true_false: 'true_false', 判断: 'true_false', 判断题: 'true_false', fill_blank: 'fill_blank', 填空: 'fill_blank', 填空题: 'fill_blank' };
    const questions = [];
    rows.forEach((row) => {
      const [subjectRaw, gradeRaw, diffRaw, typeRaw, question, optA, optB, optC, optD, answer, explanation] = row;
      if (!question) return;
      const subjectId = SUBJECT_MAP[subjectRaw] ?? Number(subjectRaw);
      const gradeLevel = Number(gradeRaw);
      const difficulty = diffRaw === 'challenge' || diffRaw === '挑战' ? 'challenge' : 'basic';
      const type = TYPE_MAP[typeRaw];
      if (!type || !subjectId || !gradeLevel) return;
      const options = [optA, optB, optC, optD].filter((o) => o !== undefined && o !== '');
      const content = { question };
      if (type === 'single_choice') {
        content.options = options;
        content.answer = answer;
      } else if (type === 'true_false') {
        content.answer = answer;
      } else {
        content.answer = answer;
      }
      if (explanation) content.explanation = explanation;
      questions.push({ subject_id: subjectId, grade_level: gradeLevel, difficulty, type, content });
    });
    return questions;
  }

  /**
   * 提交导入
   */
  async function submitImport() {
    const ta = $('#csvText');
    if (!ta) return;
    const rows = parseCsvRows(ta.value);
    if (!rows.length) {
      showToast('请先粘贴 CSV 内容', 'error');
      return;
    }
    const questions = rowsToQuestions(rows);
    if (!questions.length) {
      showToast('没有解析出有效题目，请检查格式', 'error');
      return;
    }
    try {
      showLoading(`导入中...（${questions.length} 题）`);
      const res = await api.post('/questions/import', { questions });
      const data = res.data || res;
      hideLoading();
      closeModal();
      if (data.failed_count > 0) {
        showToast(`导入完成：成功 ${data.inserted_count} 题，失败 ${data.failed_count} 题`, 'warning');
        console.warn('导入失败明细:', data.failed);
      } else {
        showToast(`🎉 成功导入 ${data.inserted_count} 题`, 'success');
      }
      loadQuestions();
    } catch (error) {
      hideLoading();
      showToast(error.message || '导入失败', 'error');
    }
  }

  /**
   * 提交题目（家长添加）
   */
  async function submitQuestion() {
    const subjectId = parseInt($('#qSubject').value, 10);
    const gradeLevel = parseInt($('#qGrade').value, 10);
    const difficulty = $('#qDifficulty').value;
    const type = $('#qType').value;
    const question = $('#qQuestion').value.trim();
    const explanation = $('#qExplanation').value.trim();

    if (!question) {
      showToast('请填写题干', 'error');
      return;
    }

    let content;
    let answer;
    if (type === 'single_choice') {
      const options = Array.from(document.querySelectorAll('.q-option'))
        .map((o) => o.value.trim())
        .filter((v) => v);
      if (options.length < 2) {
        showToast('单选至少需要 2 个选项', 'error');
        return;
      }
      const answerLabel = $('#qAnswerSingle').value;
      if (!answerLabel) {
        showToast('请选择正确答案', 'error');
        return;
      }
      content = { question, options };
      answer = answerLabel; // 存选项 label（A/B/C/D），与前端答题一致
    } else if (type === 'true_false') {
      content = { question };
      answer = $('#qAnswerTf').value === 'true';
    } else {
      const fillAnswer = $('#qAnswerFill').value.trim();
      if (!fillAnswer) {
        showToast('请填写正确答案', 'error');
        return;
      }
      content = { question, blanks: [1] };
      answer = [fillAnswer];
    }

    try {
      showLoading('保存中...');
      await api.post('/questions', {
        subject_id: subjectId,
        grade_level: gradeLevel,
        difficulty,
        type,
        content,
        answer,
        explanation,
      });
      hideLoading();
      closeModal();
      showToast('题目已添加', 'success');
      loadQuestions();
    } catch (error) {
      hideLoading();
      showToast(error.message || '保存失败', 'error');
    }
  }
})();

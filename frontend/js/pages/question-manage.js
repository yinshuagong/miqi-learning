// 题库管理页 question-manage.js
// 家长自行添加/删除题目（仅家长可访问）

/* eslint-disable */

(function () {
  'use strict';

  const $ = (sel) => document.querySelector(sel);

  /** 题型中文名 */
  const TYPE_NAMES = {
    single_choice: '单选题',
    true_false: '判断题',
    fill_blank: '填空题',
  };

  /** 科目名（id → 名称） */
  const SUBJECT_NAMES = { 1: '数学', 2: '语文', 3: '英语', 4: '科学', 5: '常识' };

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
    renderNav();
    bindEvents();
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
    grid.innerHTML = '<div class="qm-empty">加载中...</div>';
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
      renderQuestions();
    } catch (error) {
      grid.innerHTML = `<div class="qm-empty">${escapeHtml(error.message || '加载失败')}</div>`;
    }
  }

  /**
   * 渲染题目卡片
   */
  function renderQuestions() {
    const grid = $('#questionGrid');
    if (!questions.length) {
      grid.innerHTML = '<div class="qm-empty">没有符合条件的题目，点右上角「➕ 添加题目」开始创建</div>';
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
            <span style="margin-left:auto;color:#FF9800;font-weight:700;">⭐ ${q.points}</span>
          </div>
          <div class="qm-question">${escapeHtml(questionText)}</div>
          ${optionsHtml}
          <div class="qm-answer">答案：${escapeHtml(answerText)}</div>
          ${q.explanation ? `<div class="qm-explanation">解析：${escapeHtml(q.explanation)}</div>` : ''}
          <div class="qm-actions">
            <button class="btn-mini-danger" data-action="del" data-id="${q.id}">删除</button>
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
    const confirmed = await new Promise((resolve) => {
      showModal({
        title: '删除题目',
        content: '<p style="text-align:center;">确定删除这道题吗？删除后孩子练题不会再抽到。</p>',
        confirmText: '删除',
        onConfirm: () => resolve(true),
        onCancel: () => resolve(false),
      });
    });
    if (!confirmed) return;
    try {
      await api.del(`/questions/${questionId}`);
      showToast('题目已删除', 'success');
      loadQuestions();
    } catch (error) {
      showToast(error.message || '删除失败', 'error');
    }
  }

  // 暴露渲染函数供弹窗类型切换使用
  window.QM = { loadQuestions, renderQuestions };

  /**
   * 显示添加题目弹窗
   */
  function showAddModal() {
    const formHtml = `
      <div style="display:flex;flex-direction:column;gap:10px;max-height:60vh;overflow-y:auto;padding-right:4px;">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <div>
            <label style="font-size:13px;color:#666;">科目 <span style="color:#E53935;">*</span></label>
            <select class="input-field" id="qSubject">
              <option value="1">数学</option>
              <option value="2">语文</option>
              <option value="3">英语</option>
              <option value="4">科学</option>
              <option value="5">常识</option>
            </select>
          </div>
          <div>
            <label style="font-size:13px;color:#666;">年级 <span style="color:#E53935;">*</span></label>
            <select class="input-field" id="qGrade">
              <option value="1">一年级</option>
              <option value="2" selected>二年级</option>
              <option value="3">三年级</option>
              <option value="4">四年级</option>
              <option value="5">五年级</option>
              <option value="6">六年级</option>
            </select>
          </div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">
          <div>
            <label style="font-size:13px;color:#666;">难度 <span style="color:#E53935;">*</span></label>
            <select class="input-field" id="qDifficulty">
              <option value="basic">基础（10分）</option>
              <option value="challenge">挑战（20分）</option>
            </select>
          </div>
          <div>
            <label style="font-size:13px;color:#666;">题型 <span style="color:#E53935;">*</span></label>
            <select class="input-field" id="qType" onchange="window.QM.onTypeChange()">
              <option value="single_choice">单选题</option>
              <option value="true_false">判断题</option>
              <option value="fill_blank">填空题</option>
            </select>
          </div>
        </div>
        <div>
          <label style="font-size:13px;color:#666;">题干 <span style="color:#E53935;">*</span></label>
          <textarea class="input-field" id="qQuestion" rows="2" maxlength="500" placeholder="输入题目内容，如：2 + 3 = ?"></textarea>
        </div>
        <div id="qOptionsWrap">
          <label style="font-size:13px;color:#666;">选项 <span style="color:#E53935;">*</span></label>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:4px;">
            <input type="text" class="input-field q-option" placeholder="选项 A">
            <input type="text" class="input-field q-option" placeholder="选项 B">
            <input type="text" class="input-field q-option" placeholder="选项 C">
            <input type="text" class="input-field q-option" placeholder="选项 D">
          </div>
        </div>
        <div id="qAnswerWrap">
          <label style="font-size:13px;color:#666;">正确答案 <span style="color:#E53935;">*</span></label>
          <select class="input-field" id="qAnswerSingle" style="margin-top:4px;display:block;">
            <option value="">请选择</option>
            <option value="A">A</option>
            <option value="B">B</option>
            <option value="C">C</option>
            <option value="D">D</option>
          </select>
          <select class="input-field" id="qAnswerTf" style="margin-top:4px;display:none;">
            <option value="true">正确</option>
            <option value="false">错误</option>
          </select>
          <input type="text" class="input-field" id="qAnswerFill" style="margin-top:4px;display:none;" placeholder="输入正确答案，如：7">
        </div>
        <div>
          <label style="font-size:13px;color:#666;">解析（选填）</label>
          <textarea class="input-field" id="qExplanation" rows="2" maxlength="1000" placeholder="为什么是这个答案？"></textarea>
        </div>
      </div>
    `;
    showModal({
      title: '添加题目',
      content: formHtml,
      confirmText: '保存题目',
      onConfirm: submitQuestion,
    });
    window.QM.onTypeChange = onTypeChange;
    onTypeChange();
  }

  /**
   * 题型切换：动态显示选项/答案区域
   */
  function onTypeChange() {
    const type = $('#qType').value;
    $('#qOptionsWrap').style.display = type === 'single_choice' ? 'block' : 'none';
    $('#qAnswerSingle').style.display = type === 'single_choice' ? 'block' : 'none';
    $('#qAnswerTf').style.display = type === 'true_false' ? 'block' : 'none';
    $('#qAnswerFill').style.display = type === 'fill_blank' ? 'block' : 'none';
  }

  /**
   * 显示导入 CSV 弹窗
   */
  function showImportModal() {
    const formHtml = `
      <div style="display:flex;flex-direction:column;gap:10px;">
        <div style="font-size:13px;color:#666;line-height:1.6;background:#F5F5F5;padding:10px;border-radius:8px;">
          <strong>CSV 格式</strong>（每行一题，表头可省略）：
          <code style="display:block;margin-top:6px;font-size:12px;color:#333;">
科目,年级,难度,题型,题干,选项A,选项B,选项C,选项D,答案,解析<br>
数学,2,basic,single_choice,"3+5=?",7,8,9,10,B,"凑十法"<br>
语文,1,basic,true_false,"春天会下雪",错误,"常识题"<br>
数学,2,challenge,fill_blank,"12-7=___",,,,,"5","退位减法"
          </code>
          <div style="margin-top:6px;font-size:12px;color:#888;">
            科目：数学/语文/英语/科学/常识 · 年级：1-6 · 难度：basic/挑战<br>
            题型：single_choice(单选)/true_false(判断)/fill_blank(填空)<br>
            单选答案填 A/B/C/D；判断填 正确/错误；填空填 答案文本<br>
            不填的选项列留空；逗号请用英文逗号
          </div>
        </div>
        <textarea class="input-field" id="csvText" rows="10" style="font-size:12px;font-family:monospace;" placeholder="粘贴 CSV 内容..."></textarea>
        <div id="csvPreview" style="font-size:12px;color:#666;"></div>
      </div>
    `;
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
    const SUBJECT_MAP = { 数学: 1, 语文: 2, 英语: 3, 科学: 4, 常识: 5 };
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

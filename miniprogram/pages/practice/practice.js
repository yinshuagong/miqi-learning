// 每日一练：儿童=选题→答题→结果；家长=题库管理（列表/添加/导入/删除）
const api = require('../../utils/request');
const auth = require('../../utils/auth');
const ui = require('../../utils/ui');

const SUBJECTS = [
  { id: 1, name: '数学', icon: '🔢' },
  { id: 2, name: '语文', icon: '📖' },
  { id: 3, name: '英语', icon: '🔤' },
  { id: 4, name: '科学', icon: '🔬' },
  { id: 5, name: '思维训练', icon: '🧠' },
];
const TYPE_NAMES = {
  single_choice: '单选',
  true_false: '判断',
  fill_blank: '填空',
  matching: '连线',
  reading: '阅读',
  dictation: '听写',
  speaking: '口语',
};

Page({
  data: {
    isChild: true,
    ready: false,
    subjects: SUBJECTS,
    typeNames: TYPE_NAMES,
    // ---- 儿童端 ----
    view: 'setup', // setup | answer | result
    subjectId: 0,
    difficulty: '',
    count: 10,
    questions: [],
    qIndex: 0,
    current: null,      // 归一化后的当前题
    selected: '',       // 单选 label
    tfAnswer: '',       // 判断 true/false
    blanks: [],         // 填空输入
    feedback: null,     // {is_correct, correct_text, explanation}
    submitting: false,
    stats: { total: 0, correct: 0 },
    answeredIds: [],
    // ---- 家长端 ----
    pview: 'list', // list | add | import
    grade: 0,
    list: [],
    listLoading: false,
    expandedId: 0,
    // 添加表单
    form: {
      subject_id: 1,
      grade_level: 1,
      difficulty: 'basic',
      type: 'single_choice',
      question: '',
      options: ['', '', '', ''],
      answer_label: 'A',
      answer_tf: 'true',
      answer_blank: '',
      explanation: '',
    },
    labels: ['A', 'B', 'C', 'D', 'E', 'F'],
    importText: '',
    importResult: null,
  },

  onShow() {
    const tb = this.getTabBar && this.getTabBar();
    if (tb) tb.setSelected('/pages/practice/practice');
    this.boot();
  },

  async boot() {
    try {
      const user = await auth.ensureLogin();
      if (!user) return;
      getApp().setUser(user);
      await this.loadSubjects();
      const isChild = user.role !== 'parent';
      const grade = user.grade_level || 1;
      this.setData({
        isChild,
        ready: true,
        grade: isChild ? grade : 0,
        form: { ...this.data.form, grade_level: grade },
      });
      if (!isChild) this.loadList();
    } catch (e) {
      ui.errMsg(e, '登录失败，请检查网络');
    }
  },

  /** 从 /api/subjects 刷新科目标记（失败时沿用本地兜底名，与库内短名一致） */
  async loadSubjects() {
    try {
      const res = await api.get('/subjects');
      const list = (res && res.subjects) || [];
      if (!list.length) return;
      const iconById = {};
      SUBJECTS.forEach((s) => { iconById[s.id] = s.icon; });
      this.setData({
        subjects: list.map((s) => ({ id: s.id, name: s.name, icon: iconById[s.id] || '📘' })),
      });
    } catch (e) {
      // 接口失败不阻塞页面
    }
  },

  // ============ 儿童端：选题 ============

  pickSubject(e) {
    this.setData({ subjectId: Number(e.currentTarget.dataset.id) });
  },
  pickDifficulty(e) {
    const d = e.currentTarget.dataset.d;
    this.setData({ difficulty: this.data.difficulty === d ? '' : d });
  },
  clearDifficulty() {
    this.setData({ difficulty: '' });
  },
  pickCount(e) {
    this.setData({ count: Number(e.currentTarget.dataset.n) });
  },

  async startPractice() {
    const { subjectId, difficulty, count, grade } = this.data;
    const params = {
      limit: count,
      random: 'true',
      types: 'single_choice,fill_blank,true_false',
    };
    if (subjectId) params.subject_id = subjectId;
    if (grade) params.grade_level = grade;
    if (difficulty) params.difficulty = difficulty;

    ui.loading('出题中...');
    try {
      const res = await api.get('/questions', params);
      const questions = res.questions || [];
      ui.hideLoading();
      if (!questions.length) {
        ui.toast('该条件下暂无题目，换一个筛选试试');
        return;
      }
      this.setData({
        questions,
        qIndex: 0,
        view: 'answer',
        stats: { total: questions.length, correct: 0, pct: 0 },
        answeredIds: [],
        feedback: null,
      });
      this.prepareQuestion();
    } catch (e) {
      ui.hideLoading();
      ui.errMsg(e);
    }
  },

  /** 把题目归一化成渲染需要的结构 */
  prepareQuestion() {
    const q = this.data.questions[this.data.qIndex];
    let options = [];
    if (q.type === 'single_choice') {
      const raw = q.content.options || q.content.choices || [];
      const labels = 'ABCDEF';
      options = raw.map((o, i) => ({
        label: labels[i],
        text: typeof o === 'string' ? o : o.text || o.label || '',
      }));
    }
    let blankCount = 0;
    if (q.type === 'fill_blank') {
      const m = (q.content.question || '').match(/_{3,}|＿{3,}/g);
      blankCount = Math.max(1, m ? m.length : 1);
    }
    this.setData({
      current: {
        ...q,
        typeText: TYPE_NAMES[q.type] || q.type,
        options,
        blankCount,
      },
      selected: '',
      tfAnswer: '',
      blanks: new Array(blankCount).fill(''),
      feedback: null,
    });
  },

  pickOption(e) {
    if (this.data.feedback) return;
    this.setData({ selected: e.currentTarget.dataset.label });
  },
  pickTf(e) {
    if (this.data.feedback) return;
    this.setData({ tfAnswer: e.currentTarget.dataset.v });
  },
  onBlankInput(e) {
    const i = Number(e.currentTarget.dataset.i);
    const blanks = this.data.blanks.slice();
    blanks[i] = e.detail.value;
    this.setData({ blanks });
  },

  /** 组装提交 answer（按题型） */
  buildAnswer() {
    const { current, selected, tfAnswer, blanks } = this.data;
    if (current.type === 'single_choice') {
      if (!selected) {
        ui.toast('请选择一个选项');
        return undefined;
      }
      return selected;
    }
    if (current.type === 'true_false') {
      if (tfAnswer === '') {
        ui.toast('请选择对或错');
        return undefined;
      }
      return tfAnswer === 'true';
    }
    // fill_blank
    const arr = blanks.map((s) => (s || '').trim());
    if (arr.some((s) => s === '') || (arr.length === 1 && arr[0] === '')) {
      ui.toast('请填写空白处');
      return undefined;
    }
    return arr.length === 1 ? arr[0] : arr;
  },

  async submitAnswer() {
    const answer = this.buildAnswer();
    if (answer === undefined) return;
    const { current, qIndex, questions, stats } = this.data;
    this.setData({ submitting: true });
    try {
      const res = await api.post(`/questions/${current.id}/submit`, { answer });
      const correctText = this.resolveCorrect(res.correct_answer);
      const idMark = current.id;
      // WXML 表达式不支持函数调用，正确率在此预计算
      const newStats = {
        total: stats.total,
        correct: stats.correct + (res.is_correct ? 1 : 0),
      };
      newStats.pct = newStats.total ? Math.round((newStats.correct * 100) / newStats.total) : 0;
      this.setData({
        feedback: {
          is_correct: res.is_correct,
          correct_text: correctText,
          explanation: res.explanation || '',
        },
        submitting: false,
        stats: newStats,
        answeredIds: [...this.data.answeredIds, idMark],
      });
    } catch (e) {
      this.setData({ submitting: false });
      ui.errMsg(e, '提交失败');
    }
  },

  /** 把后端 correct_answer 转成可读文本 */
  resolveCorrect(answer) {
    const { current } = this.data;
    if (current.type === 'true_false') return answer === true || answer === 'true' ? '对 ✓' : '错 ✗';
    if (current.type === 'single_choice') {
      const opt = current.options.find(
        (o) => o.label === String(answer) || o.text === String(answer)
      );
      return opt ? `${opt.label}. ${opt.text}` : String(answer);
    }
    return Array.isArray(answer) ? answer.join(' / ') : String(answer);
  },

  nextQuestion() {
    const { qIndex, questions } = this.data;
    if (qIndex + 1 >= questions.length) {
      this.setData({ view: 'result' });
      return;
    }
    this.setData({ qIndex: qIndex + 1 });
    this.prepareQuestion();
  },

  async nextRound() {
    // 换一组：排除已答过的题
    const { subjectId, difficulty, count, grade } = this.data;
    const params = {
      limit: count,
      random: 'true',
      types: 'single_choice,fill_blank,true_false',
      exclude_ids: this.data.answeredIds.join(','),
    };
    if (subjectId) params.subject_id = subjectId;
    if (grade) params.grade_level = grade;
    if (difficulty) params.difficulty = difficulty;
    try {
      const res = await api.get('/questions', params);
      let questions = res.questions || [];
      if (!questions.length) {
        // 全部答完则清空排除重新出题
        const res2 = await api.get('/questions', {
          ...params,
          exclude_ids: undefined,
        });
        questions = res2.questions || [];
      }
      if (!questions.length) {
        ui.toast('题库暂无更多题目');
        return;
      }
      this.setData({
        questions,
        qIndex: 0,
        view: 'answer',
        stats: { total: questions.length, correct: 0, pct: 0 },
        answeredIds: [],
      });
      this.prepareQuestion();
    } catch (e) {
      ui.errMsg(e);
    }
  },

  backToSetup() {
    this.setData({ view: 'setup', questions: [], current: null });
  },

  // ============ 家长端：题库管理 ============

  pswitch(e) {
    this.setData({ pview: e.currentTarget.dataset.v, expandedId: 0 });
    if (e.currentTarget.dataset.v === 'list') this.loadList();
  },

  async loadList() {
    this.setData({ listLoading: true });
    try {
      const params = { limit: 50, random: 'false' };
      if (this.data.subjectId) params.subject_id = this.data.subjectId;
      if (this.data.grade) params.grade_level = this.data.grade;
      if (this.data.difficulty) params.difficulty = this.data.difficulty;
      const res = await api.get('/questions', params);
      const list = (res.questions || []).map((q) => ({
        ...q,
        typeText: TYPE_NAMES[q.type] || q.type,
        subject: ((this.data.subjects || SUBJECTS).find((s) => s.id === q.subject_id) || {}).name || '-',
        answerText: this.answerToText(q),
      }));
      this.setData({ list, listLoading: false });
    } catch (e) {
      this.setData({ listLoading: false });
      ui.errMsg(e);
    }
  },

  answerToText(q) {
    if (q.type === 'true_false') return q.answer === true || q.answer === 'true' ? '对' : '错';
    if (q.type === 'fill_blank') return Array.isArray(q.answer) ? q.answer.join(' / ') : String(q.answer);
    if (q.type === 'single_choice') {
      const raw = q.content.options || [];
      const idx = 'ABCDEF'.indexOf(String(q.answer));
      if (idx >= 0 && raw[idx]) {
        return String(q.answer) + '. ' + (typeof raw[idx] === 'string' ? raw[idx] : raw[idx].text);
      }
      return String(q.answer);
    }
    return typeof q.answer === 'object' ? JSON.stringify(q.answer) : String(q.answer);
  },

  pSubject(e) {
    this.setData({ subjectId: Number(e.currentTarget.dataset.id) });
  },
  pGrade(e) {
    const idx = Number(e.detail.value);
    const g = [0, 1, 2, 3, 4, 5, 6][idx] || 0;
    this.setData({ grade: g, form: { ...this.data.form, grade_level: g || this.data.form.grade_level } });
  },
  pDifficulty(e) {
    const d = e.currentTarget.dataset.d;
    this.setData({ difficulty: this.data.difficulty === d ? '' : d });
  },
  toggleItem(e) {
    const id = Number(e.currentTarget.dataset.id);
    this.setData({ expandedId: this.data.expandedId === id ? 0 : id });
  },

  async deleteQuestion(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (!(await ui.confirm('确定删除这道题吗？删除后不可恢复'))) return;
    try {
      await api.del(`/questions/${id}`);
      ui.ok('已删除');
      this.loadList();
    } catch (err) {
      ui.errMsg(err);
    }
  },

  // ---- 添加题目表单 ----
  fSubject(e) {
    this.setData({ form: { ...this.data.form, subject_id: Number(e.currentTarget.dataset.id) } });
  },
  fGrade(e) {
    this.setData({ form: { ...this.data.form, grade_level: Number(e.detail.value) + 1 } });
  },
  fDifficulty(e) {
    this.setData({ form: { ...this.data.form, difficulty: e.currentTarget.dataset.d } });
  },
  fType(e) {
    this.setData({ form: { ...this.data.form, type: e.currentTarget.dataset.t } });
  },
  fInput(e) {
    const { field, i } = e.currentTarget.dataset;
    if (field === 'option') {
      const options = this.data.form.options.slice();
      options[Number(i)] = e.detail.value;
      this.setData({ form: { ...this.data.form, options } });
    } else {
      this.setData({ form: { ...this.data.form, [field]: e.detail.value } });
    }
  },
  fAnswerLabel(e) {
    this.setData({ form: { ...this.data.form, answer_label: e.currentTarget.dataset.l } });
  },
  fAnswerTf(e) {
    this.setData({ form: { ...this.data.form, answer_tf: e.currentTarget.dataset.v } });
  },
  addOptionRow() {
    const options = this.data.form.options.slice();
    if (options.length >= 6) return;
    options.push('');
    this.setData({ form: { ...this.data.form, options } });
  },

  async submitQuestion() {
    const f = this.data.form;
    if (!f.question.trim()) {
      ui.toast('请输入题干');
      return;
    }
    const content = { question: f.question.trim() };
    let answer;
    if (f.type === 'single_choice') {
      const options = f.options.map((s) => s.trim()).filter((s) => s !== '');
      if (options.length < 2) {
        ui.toast('单选至少需要 2 个选项');
        return;
      }
      if ('ABCDEF'.indexOf(f.answer_label) >= options.length) {
        ui.toast('请设置正确答案（当前答案超出选项范围）');
        return;
      }
      content.options = options;
      answer = f.answer_label;
    } else if (f.type === 'true_false') {
      answer = f.answer_tf === 'true';
    } else {
      if (!f.answer_blank.trim()) {
        ui.toast('请输入填空答案');
        return;
      }
      content.blanks = [1];
      answer = [f.answer_blank.trim()];
    }

    ui.loading('保存中...');
    try {
      await api.post('/questions', {
        subject_id: f.subject_id,
        grade_level: f.grade_level,
        difficulty: f.difficulty,
        type: f.type,
        content,
        answer,
        explanation: f.explanation || undefined,
      });
      ui.hideLoading();
      ui.ok('题目已添加');
      this.setData({
        form: { ...f, question: '', options: ['', '', '', ''], answer_blank: '', explanation: '' },
        pview: 'list',
      });
      this.loadList();
    } catch (e) {
      ui.hideLoading();
      ui.errMsg(e);
    }
  },

  // ---- 批量导入 ----
  onImportInput(e) {
    this.setData({ importText: e.detail.value });
  },

  async doImport() {
    let arr;
    try {
      arr = JSON.parse(this.data.importText);
    } catch (e) {
      ui.toast('JSON 格式有误，请检查');
      return;
    }
    if (!Array.isArray(arr) || !arr.length) {
      ui.toast('请粘贴题目数组，如 [{"subject_id":1,...}]');
      return;
    }
    ui.loading('导入中...');
    try {
      const res = await api.post('/questions/import', { questions: arr });
      ui.hideLoading();
      this.setData({
        importResult: res,
        importText: '',
      });
      ui.ok(`成功 ${res.inserted_count} 条`);
    } catch (e) {
      ui.hideLoading();
      ui.errMsg(e);
    }
  },
});

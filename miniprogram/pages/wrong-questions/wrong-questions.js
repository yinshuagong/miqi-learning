// 错题本：儿童=错题列表/到期复习/订正/标记掌握；家长=查看/手动新增/删除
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
    seg: 'list', // list | due
    subjectId: 0,
    showMastered: false,
    items: [],
    dueCount: 0,
    expandedId: 0,
    // 订正状态
    reviewState: {}, // id -> {selected, tfAnswer, blank}
    reviewResult: {}, // id -> {is_correct, correct_text, explanation, next_review_date, is_mastered}
    // 家长
    children: [],
    addChildId: 0,
    addForm: null, // { question, answer, question_id }
  },

  onShow() {
    this.boot();
  },

  async boot() {
    let user;
    try {
      user = await auth.ensureLogin();
    } catch (e) {
      ui.errMsg(e, '登录失败');
      return;
    }
    if (!user) return;
    getApp().setUser(user);
    await this.loadSubjects();
    const isChild = user.role !== 'parent';
    this.setData({ isChild, ready: true });
    if (isChild) {
      this.loadList();
      this.loadDue();
    } else {
      const res = await api.get('/auth/children');
      const children = res.children || [];
      this.setData({ children, addChildId: children.length ? children[0].id : 0 });
      this.loadList();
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

  switchSeg(e) {
    this.setData({ seg: e.currentTarget.dataset.seg, expandedId: 0 });
    if (e.currentTarget.dataset.seg === 'due') this.loadDue();
    else this.loadList();
  },

  pickSubject(e) {
    this.setData({ subjectId: Number(e.currentTarget.dataset.id) });
    this.loadList();
  },
  toggleMastered() {
    this.setData({ showMastered: !this.data.showMastered });
    this.loadList();
  },

  normalize(list) {
    return list.map((w) => ({
      ...w,
      typeText: TYPE_NAMES[w.question_type] || w.question_type,
      subjectName: w.subject_name || '其他',
      subjectIcon: ((this.data.subjects || SUBJECTS).find((s) => s.id === w.subject_id) || {}).icon || '📘',
      questionText: (w.question_content && w.question_content.question) || '(题目内容缺失)',
      options: w.question_type === 'single_choice'
        ? ((w.question_content.options || w.question_content.choices || []).map((o, i) => ({
            label: 'ABCDEF'[i],
            text: typeof o === 'string' ? o : o.text || o.label || '',
          })))
        : [],
      blankCount: w.question_type === 'fill_blank'
        ? Math.max(1, ((w.question_content.question || '').match(/_{3,}|＿{3,}/g) || []).length)
        : 0,
    }));
  },

  async loadList() {
    try {
      const params = { is_mastered: this.data.showMastered ? 'true' : 'false' };
      if (this.data.subjectId) params.subject_id = this.data.subjectId;
      if (!this.data.isChild && this.data.addChildId) params.child_id = this.data.addChildId;
      const res = await api.get('/wrong-questions', params);
      this.setData({ items: this.normalize(res.wrong_questions || []) });
    } catch (e) {
      ui.errMsg(e);
    }
  },

  async loadDue() {
    try {
      const res = await api.get('/wrong-questions/due');
      this.setData({
        items: this.normalize(res.due_reviews || []),
        dueCount: res.count || 0,
      });
    } catch (e) {
      ui.errMsg(e);
    }
  },

  onChildPick(e) {
    this.setData({ addChildId: Number(e.currentTarget.dataset.id) });
    this.loadList();
  },

  toggleItem(e) {
    const id = Number(e.currentTarget.dataset.id);
    this.setData({
      expandedId: this.data.expandedId === id ? 0 : id,
      reviewResult: { ...this.data.reviewResult, [id]: null },
    });
  },

  // ---- 订正 ----
  pickOption(e) {
    const id = Number(e.currentTarget.dataset.id);
    const st = { ...this.data.reviewState, [id]: { ...this.data.reviewState[id], selected: e.currentTarget.dataset.label } };
    this.setData({ reviewState: st });
  },
  pickTf(e) {
    const id = Number(e.currentTarget.dataset.id);
    const st = { ...this.data.reviewState, [id]: { ...this.data.reviewState[id], tfAnswer: e.currentTarget.dataset.v } };
    this.setData({ reviewState: st });
  },
  onBlankInput(e) {
    const id = Number(e.currentTarget.dataset.id);
    const st = { ...this.data.reviewState, [id]: { ...this.data.reviewState[id], blank: e.detail.value } };
    this.setData({ reviewState: st });
  },

  async submitReview(e) {
    const id = Number(e.currentTarget.dataset.id);
    const item = this.data.items.find((x) => x.id === id);
    const st = this.data.reviewState[id] || {};
    let answer;
    if (item.question_type === 'single_choice') {
      if (!st.selected) return ui.toast('请选择答案');
      answer = st.selected;
    } else if (item.question_type === 'true_false') {
      if (!st.tfAnswer) return ui.toast('请选择对或错');
      answer = st.tfAnswer === 'true';
    } else {
      if (!st.blank || !st.blank.trim()) return ui.toast('请填写答案');
      answer = st.blank.trim();
    }
    try {
      ui.loading('提交中...');
      const res = await api.post(`/wrong-questions/${id}/review`, { answer });
      ui.hideLoading();
      // 展示正确答案文本
      let correctText = '';
      if (item.question_type === 'true_false') {
        correctText = res.correct_answer === true || res.correct_answer === 'true' ? '对' : '错';
      } else if (item.question_type === 'single_choice') {
        const opt = item.options.find((o) => o.label === String(res.correct_answer) || o.text === String(res.correct_answer));
        correctText = opt ? `${opt.label}. ${opt.text}` : String(res.correct_answer);
      } else {
        correctText = Array.isArray(res.correct_answer) ? res.correct_answer.join(' / ') : String(res.correct_answer);
      }
      this.setData({
        reviewResult: {
          ...this.data.reviewResult,
          [id]: {
            is_correct: res.is_correct,
            correct_text: correctText,
            explanation: res.explanation || '',
            next_review_date: res.next_review_date,
            is_mastered: res.is_mastered,
          },
        },
      });
      if (res.is_mastered) ui.ok('太棒了，这道题已掌握！');
    } catch (err) {
      ui.hideLoading();
      ui.errMsg(err);
    }
  },

  async markMastered(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (!(await ui.confirm('确定这道题已经掌握了吗？'))) return;
    try {
      await api.put(`/wrong-questions/${id}/mastered`, {});
      ui.ok('已标记掌握 🎉');
      this.data.seg === 'due' ? this.loadDue() : this.loadList();
    } catch (err) {
      ui.errMsg(err);
    }
  },

  // ---- 家长：手动新增 / 删除 ----
  openAdd() {
    ui.lockTabbar();
    this.setData({ addForm: { mode: 'text', question: '', answer: '', question_id: '' } });
  },
  closeAdd() {
    ui.unlockTabbar();
    this.setData({ addForm: null });
  },
  setAddMode(e) {
    this.setData({ addForm: { ...this.data.addForm, mode: e.currentTarget.dataset.m } });
  },
  afInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ addForm: { ...this.data.addForm, [field]: e.detail.value } });
  },

  async saveAdd() {
    const f = this.data.addForm;
    if (!this.data.addChildId) {
      ui.toast('请先选择孩子');
      return;
    }
    try {
      let body;
      if (f.mode === 'ref') {
        const qid = Number(f.question_id);
        if (!qid) return ui.toast('请输入题目 ID');
        body = { child_id: this.data.addChildId, question_id: qid };
      } else {
        if (!f.question.trim()) return ui.toast('请输入题目内容');
        if (!f.answer.trim()) return ui.toast('请输入正确答案');
        body = {
          child_id: this.data.addChildId,
          subject_id: this.data.subjectId || undefined,
          content: { question: f.question.trim() },
          answer: f.answer.trim(),
        };
      }
      ui.loading('添加中...');
      await api.post('/wrong-questions', body);
      ui.hideLoading();
      ui.ok('已加入错题本');
      this.closeAdd();
      this.loadList();
    } catch (e) {
      ui.hideLoading();
      ui.errMsg(e);
    }
  },

  async deleteWq(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (!(await ui.confirm('确定删除该错题吗？'))) return;
    try {
      await api.del(`/wrong-questions/${id}`);
      ui.ok('已删除');
      this.loadList();
    } catch (err) {
      ui.errMsg(err);
    }
  },
});

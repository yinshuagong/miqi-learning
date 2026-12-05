// 打卡页：儿童=任务+习惯打卡；家长=审核中心+任务/习惯/徽章管理
const api = require('../../utils/request');
const auth = require('../../utils/auth');
const fmt = require('../../utils/format');
const ui = require('../../utils/ui');

const REQUIREMENT_TYPES = [
  { v: 'habit_streak', name: '连续打卡天数' },
  { v: 'questions_answered', name: '累计答题数' },
  { v: 'tasks_completed', name: '累计完成任务' },
  { v: 'wrong_questions_mastered', name: '攻克错题数' },
  { v: 'pet_level', name: '宠物等级' },
];
const BADGE_TYPES = Object.fromEntries(REQUIREMENT_TYPES.map((t) => [t.v, t.name]));

Page({
  data: {
    isChild: true,
    ready: false,
    today: '',
    // ---- 儿童端 ----
    seg: 'tasks', // tasks | habits
    tasks: [],
    habits: [],
    showStats: false,
    statBars: [],
    statHabits: [],
    // ---- 家长端 ----
    pseg: 'review', // review | taskMgmt | habitMgmt | badges
    reviewStatus: 'pending', // pending | all
    reviews: [],
    reviewTotal: 0,
    checkedCount: 0,
    allChecked: false,
    // 任务/习惯管理表单
    taskForm: null, // null=关闭
    editingTaskId: 0,
    habitForm: null,
    editingHabitId: 0,
    parentTasks: [],
    parentHabits: [],
    badges: [],
    badgeForm: null,
    requirementTypes: REQUIREMENT_TYPES,
    reqTypeIndex: 0,
    datePick: '',
    // picker 临时
    cats: [
      { v: 'study', name: '学习' },
      { v: 'reading', name: '阅读' },
      { v: 'exercise', name: '运动' },
      { v: 'life', name: '生活' },
      { v: 'other', name: '其他' },
    ],
    habitCats: [
      { v: 'study', name: '学习' },
      { v: 'life', name: '生活' },
      { v: 'sport', name: '运动' },
    ],
  },

  onShow() {
    const tb = this.getTabBar && this.getTabBar();
    if (tb) tb.setSelected('/pages/checkin/checkin');
    // 首页宫格可携带目标 seg
    const app = getApp();
    if (app.globalData.checkinSeg) {
      const seg = app.globalData.checkinSeg;
      app.globalData.checkinSeg = '';
      if (this.data.isChild || !this.data.ready) {
        this.setData({ seg: seg === 'habits' ? 'habits' : 'tasks' });
        if (seg === 'review') this.setData({ pseg: 'review' });
      } else if (seg === 'review') {
        this.setData({ pseg: 'review' });
      }
    }
    this.boot();
  },

  async boot() {
    let user;
    try {
      user = await auth.ensureLogin();
    } catch (e) {
      ui.errMsg(e, '登录失败，请检查网络');
      return;
    }
    if (!user) return;
    getApp().setUser(user);
    const isChild = user.role !== 'parent';
    this.setData({ isChild, ready: true, today: fmt.todayStr() });
    if (this.data.isChild) this.loadChild();
    else this.loadParent();
  },

  switchSeg(e) {
    const seg = e.currentTarget.dataset.seg;
    this.setData({ seg });
    if (seg === 'habits') this.loadHabits();
    else this.loadTasks();
  },

  // ============ 儿童端：任务 ============

  async loadTasks() {
    try {
      const res = await api.get('/tasks', { date: fmt.todayStr() });
      const tasks = (res || [])
        .filter((t) => t.is_active !== false)
        .map((t) => ({
          ...t,
          doneCount: t.today_count || 0,
          pendingN: t.pending_count || 0,
          pendingRecords: (t.pending_records || []).map((r) => ({
            id: r.id,
            timeText: fmt.dateTime(r.created_at),
          })),
          limit: t.daily_limit || 1,
          allDone: (t.today_count || 0) >= (t.daily_limit || 1),
          full: (t.today_count || 0) + (t.pending_count || 0) >= (t.daily_limit || 1),
          catIcon: { study: '📝', reading: '📖', exercise: '🏃', life: '🏠', other: '⭐' }[t.category] || '📝',
          schedText: t.scheduled_date ? `指定日期 ${fmt.shortDate(t.scheduled_date)}` : '每日任务',
        }));
      this.setData({ tasks });
    } catch (e) {
      ui.errMsg(e);
    }
  },

  async completeTask(e) {
    const id = Number(e.currentTarget.dataset.id);
    try {
      ui.loading('提交中...');
      const res = await api.post(`/tasks/${id}/complete`, {});
      ui.hideLoading();
      ui.toast(res.message || '已完成，等待家长审核');
      this.loadTasks();
    } catch (err) {
      ui.hideLoading();
      ui.errMsg(err);
    }
  },

  async cancelSubmission(e) {
    const { kind, id } = e.currentTarget.dataset;
    const recordId = Number(id);
    if (!(await ui.confirm(kind === 'task'
      ? '确定撤销这次任务提交吗？撤销后可以重新提交。'
      : '确定撤销这次习惯打卡吗？撤销后可以重新打卡。', '撤销待审核记录'))) return;

    ui.loading('撤销中...');
    try {
      await api.post(`/reviews/${kind}/${recordId}/cancel`, {});
      ui.hideLoading();
      ui.toast('已撤销，可以重新提交');
      if (kind === 'task') this.loadTasks();
      else this.loadHabits();
    } catch (err) {
      ui.hideLoading();
      ui.errMsg(err);
      if (err.status === 409) {
        if (kind === 'task') this.loadTasks();
        else this.loadHabits();
      }
    }
  },

  // ============ 儿童端：习惯 ============

  async loadHabits() {
    try {
      const res = await api.get('/habits');
      const habits = (res.habits || []).map((h) => ({
        ...h,
        pendingN: h.pending_count || 0,
        pendingRecords: (h.pending_records || []).map((r) => ({
          id: r.id,
          timeText: fmt.dateTime(r.created_at),
        })),
        limit: h.daily_limit || 1,
        full: (h.today_count || 0) + (h.pending_count || 0) >= (h.daily_limit || 1),
        catIcon: { study: '📚', life: '🏠', sport: '⚽' }[h.category] || '⭐',
      }));
      this.setData({ habits });
    } catch (e) {
      ui.errMsg(e);
    }
  },

  async checkinHabit(e) {
    const id = Number(e.currentTarget.dataset.id);
    try {
      ui.loading('打卡中...');
      const res = await api.post(`/habits/${id}/checkin`, {});
      ui.hideLoading();
      ui.toast(res.message || '打卡成功，等待家长审核');
      this.loadHabits();
    } catch (err) {
      ui.hideLoading();
      ui.errMsg(err);
    }
  },

  toggleStats() {
    const show = !this.data.showStats;
    this.setData({ showStats: show });
    if (show) this.loadStats();
  },

  async loadStats() {
    try {
      const res = await api.get('/habits/statistics', { period: 'week' });
      const daily = (res.statistics && res.statistics.daily) || [];
      const max = Math.max(1, ...daily.map((d) => d.count || 0));
      const statBars = daily.map((d) => ({
        date: fmt.shortDate(d.date),
        count: d.count || 0,
        pct: Math.round(((d.count || 0) / max) * 100),
      }));
      this.setData({ statBars });
    } catch (e) { /* 忽略 */ }
  },

  // ============ 家长端 ============

  pswitch(e) {
    const pseg = e.currentTarget.dataset.seg;
    this.setData({ pseg });
    if (pseg === 'review') this.loadReviews();
    else if (pseg === 'taskMgmt') this.loadParentTasks();
    else if (pseg === 'habitMgmt') this.loadParentHabits();
    else if (pseg === 'badges') this.loadBadges();
  },

  async loadParent() {
    await this.loadReviews();
  },

  // ---- 审核 ----
  setReviewStatus(e) {
    this.setData({ reviewStatus: e.currentTarget.dataset.s });
    this.loadReviews();
  },

  async loadReviews() {
    ui.loading();
    try {
      const res = await api.get('/reviews', {
        status: this.data.reviewStatus === 'all' ? 'all' : 'pending',
      });
      const reviews = (res.reviews || []).map((r) => ({
        ...r,
        icon: r.kind === 'task' ? '📋' : '⭐',
        pointsText: r.points || r.points_earned || 0,
        dateText: r.completed_date || r.checkin_date || '',
        timeText: fmt.dateTime(r.created_at),
        // 审核人：已通过的记录显示是哪位家长审的（老数据无记录时用「历史记录」兜底）
        reviewerText: r.status === 'cancelled' ? '儿童撤销' : (r.reviewer_name || (r.status !== 'pending' ? '历史记录' : '')),
        reviewedText: r.reviewed_at ? fmt.dateTime(r.reviewed_at) : (r.status === 'cancelled' ? fmt.dateTime(r.updated_at || r.created_at) : ''),
        checked: false,
      }));
      this.setData({ reviews, reviewTotal: res.total || 0, checkedCount: 0, allChecked: false });
      ui.hideLoading();
    } catch (e) {
      ui.hideLoading();
      ui.errMsg(e);
    }
  },

  // ---- 批量勾选与批量审核 ----

  onCheckReview(e) {
    const id = Number(e.currentTarget.dataset.id);
    const reviews = this.data.reviews.map((r) =>
      r.id === id && r.status === 'pending' ? { ...r, checked: !r.checked } : r
    );
    this.syncCheckState(reviews);
  },

  onCheckAll() {
    const target = !this.data.allChecked;
    const reviews = this.data.reviews.map((r) =>
      r.status === 'pending' ? { ...r, checked: target } : r
    );
    this.syncCheckState(reviews);
  },

  syncCheckState(reviews) {
    const checkedCount = reviews.filter((r) => r.checked).length;
    const pendingCount = reviews.filter((r) => r.status === 'pending').length;
    this.setData({ reviews, checkedCount, allChecked: pendingCount > 0 && checkedCount === pendingCount });
  },

  async batchReview(e) {
    const action = e.currentTarget.dataset.action;
    const targets = this.data.reviews.filter((r) => r.checked && r.status === 'pending');
    if (!targets.length) {
      ui.toast('请先勾选要操作的记录');
      return;
    }
    const tips = {
      approve: `确定批量通过 ${targets.length} 条并发放积分吗？`,
      reject: `确定批量拒绝 ${targets.length} 条吗？`,
    };
    if (!(await ui.confirm(tips[action] || '确定操作吗？', '批量操作'))) return;
    ui.loading('批量处理中...');
    let ok = 0;
    let fail = 0;
    for (const t of targets) {
      try {
        await api.post(`/reviews/${t.kind}/${t.id}/${action}`, {});
        ok++;
      } catch (err) {
        fail++;
      }
    }
    ui.hideLoading();
    wx.showModal({
      title: '批量操作完成',
      content: `成功 ${ok} 条${fail ? `，失败 ${fail} 条（可能已被处理过）` : ''}`,
      showCancel: false,
    });
    this.loadReviews();
  },

  async doReview(e) {
    const { kind, id, action } = e.currentTarget.dataset;
    const tips = {
      approve: '确定通过并发放积分吗？',
      reject: '确定拒绝该提交吗？',
      revert: '确定撤销吗？已发放的积分会扣回。',
    };
    if (!(await ui.confirm(tips[action] || '确定操作吗？'))) return;
    ui.loading();
    try {
      await api.post(`/reviews/${kind}/${id}/${action}`, {});
      ui.hideLoading();
      ui.ok(action === 'approve' ? '已通过 ✓' : action === 'reject' ? '已拒绝' : '已撤销');
      this.loadReviews();
    } catch (err) {
      ui.hideLoading();
      ui.errMsg(err);
    }
  },

  // ---- 任务管理 ----
  async loadParentTasks() {
    try {
      const res = await api.get('/tasks', { date: fmt.todayStr() });
      const tasks = (res || []).map((t) => ({
        ...t,
        catIcon: { study: '📝', reading: '📖', exercise: '🏃', life: '🏠', other: '⭐' }[t.category] || '📝',
        doneCount: (t.completions || []).length,
        schedText: t.scheduled_date ? fmt.shortDate(t.scheduled_date) : '',
      }));
      this.setData({ parentTasks: tasks });
    } catch (e) {
      ui.errMsg(e);
    }
  },

  newTask() {
    ui.lockTabbar();
    this.setData({
      editingTaskId: 0,
      datePick: '',
      taskForm: {
        title: '',
        description: '',
        points: 5,
        category: 'study',
        repeat_type: 'daily',
        daily_limit: 1,
        scheduled_date: '',
        end_date: '',
      },
    });
  },
  editTask(e) {
    const t = this.data.parentTasks.find((x) => x.id === Number(e.currentTarget.dataset.id));
    if (!t) return;
    ui.lockTabbar();
    this.setData({
      editingTaskId: t.id,
      datePick: t.scheduled_date || '',
      taskForm: {
        title: t.title,
        description: t.description || '',
        points: t.points,
        category: t.category || 'study',
        repeat_type: t.repeat_type || 'daily',
        daily_limit: t.daily_limit || 1,
        scheduled_date: t.scheduled_date || '',
        end_date: t.end_date || '',
      },
    });
  },
  closeTaskForm() {
    ui.unlockTabbar();
    this.setData({ taskForm: null, editingTaskId: 0 });
  },
  tfInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ taskForm: { ...this.data.taskForm, [field]: e.detail.value } });
  },
  tfCat(e) {
    this.setData({ taskForm: { ...this.data.taskForm, category: e.currentTarget.dataset.v } });
  },
  tfRepeat(e) {
    this.setData({
      taskForm: {
        ...this.data.taskForm,
        repeat_type: e.currentTarget.dataset.v,
        scheduled_date: e.currentTarget.dataset.v === 'daily' ? '' : this.data.taskForm.scheduled_date,
      },
    });
  },
  tfDate(e) {
    // 指定日期任务：选日期同时 repeat_type=once
    const d = e.detail.value;
    this.setData({ datePick: d, taskForm: { ...this.data.taskForm, scheduled_date: d, repeat_type: 'once' } });
  },
  tfEndDate(e) {
    this.setData({ taskForm: { ...this.data.taskForm, end_date: e.detail.value } });
  },

  async saveTask() {
    const f = this.data.taskForm;
    if (!f.title.trim()) {
      ui.toast('请输入任务标题');
      return;
    }
    const body = {
      title: f.title.trim(),
      description: f.description || undefined,
      points: Number(f.points) || 5,
      category: f.category,
      repeat_type: f.repeat_type,
      daily_limit: Number(f.daily_limit) || 1,
      scheduled_date: f.scheduled_date || undefined,
      end_date: f.end_date || undefined,
    };
    ui.loading('保存中...');
    try {
      if (this.data.editingTaskId) {
        await api.put(`/tasks/${this.data.editingTaskId}`, body);
      } else {
        await api.post('/tasks', body);
      }
      ui.hideLoading();
      ui.ok('已保存');
      this.closeTaskForm();
      this.loadParentTasks();
    } catch (e) {
      ui.hideLoading();
      ui.errMsg(e);
    }
  },

  async toggleTaskActive(e) {
    const { id, active } = e.currentTarget.dataset;
    try {
      await api.put(`/tasks/${id}`, { is_active: !active });
      ui.ok(active ? '已停用' : '已启用');
      this.loadParentTasks();
    } catch (err) {
      ui.errMsg(err);
    }
  },

  async deleteTask(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (!(await ui.confirm('删除后该任务的记录仍保留，确定删除任务吗？'))) return;
    try {
      await api.del(`/tasks/${id}`);
      ui.ok('已删除');
      this.loadParentTasks();
    } catch (err) {
      ui.errMsg(err);
    }
  },

  // ---- 习惯管理 ----
  async loadParentHabits() {
    try {
      const res = await api.get('/habits');
      const habits = (res.habits || []).map((h) => ({
        ...h,
        catIcon: { study: '📚', life: '🏠', sport: '⚽' }[h.category] || '⭐',
        catName: { study: '学习', life: '生活', sport: '运动' }[h.category] || h.category,
        childText: (h.children || []).map((c) => `${c.nickname}${c.checked_today ? '✅' : ''}${c.streak ? '🔥' + c.streak : ''}`).join('　'),
      }));
      this.setData({ parentHabits: habits });
    } catch (e) {
      ui.errMsg(e);
    }
  },

  newHabit() {
    ui.lockTabbar();
    this.setData({
      editingHabitId: 0,
      habitForm: { name: '', category: 'study', icon: '⭐', points: 10, daily_limit: 1, description: '' },
    });
  },
  editHabit(e) {
    const h = this.data.parentHabits.find((x) => x.id === Number(e.currentTarget.dataset.id));
    if (!h) return;
    ui.lockTabbar();
    this.setData({
      editingHabitId: h.id,
      habitForm: {
        name: h.name,
        category: h.category,
        icon: h.icon || '⭐',
        points: h.points,
        daily_limit: h.daily_limit || 1,
        description: h.description || '',
      },
    });
  },
  closeHabitForm() {
    ui.unlockTabbar();
    this.setData({ habitForm: null, editingHabitId: 0 });
  },
  hfInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ habitForm: { ...this.data.habitForm, [field]: e.detail.value } });
  },
  hfCat(e) {
    this.setData({ habitForm: { ...this.data.habitForm, category: e.currentTarget.dataset.v } });
  },

  async saveHabit() {
    const f = this.data.habitForm;
    if (!f.name.trim()) {
      ui.toast('请输入习惯名称');
      return;
    }
    const body = {
      name: f.name.trim(),
      category: f.category,
      icon: f.icon || '⭐',
      points: Number(f.points) || 10,
      daily_limit: Number(f.daily_limit) || 1,
      description: f.description || undefined,
    };
    ui.loading('保存中...');
    try {
      if (this.data.editingHabitId) {
        await api.put(`/habits/${this.data.editingHabitId}`, body);
      } else {
        await api.post('/habits', body);
      }
      ui.hideLoading();
      ui.ok('已保存');
      this.closeHabitForm();
      this.loadParentHabits();
    } catch (e) {
      ui.hideLoading();
      ui.errMsg(e);
    }
  },

  async deleteHabit(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (!(await ui.confirm('确定删除该习惯吗？'))) return;
    try {
      await api.del(`/habits/${id}`);
      ui.ok('已删除');
      this.loadParentHabits();
    } catch (err) {
      ui.errMsg(err);
    }
  },

  // ---- 徽章管理 ----
  async loadBadges() {
    try {
      const res = await api.get('/badges');
      const badges = (res.badges || []).map((b) => ({
        ...b,
        reqName: BADGE_TYPES[b.requirement_type] || b.requirement_type,
      }));
      this.setData({ badges });
    } catch (e) {
      ui.errMsg(e);
    }
  },

  newBadge() {
    ui.lockTabbar();
    this.setData({ badgeForm: { name: '', icon: '🏅', requirement_value: 7, points_reward: 20 } });
  },
  closeBadgeForm() {
    ui.unlockTabbar();
    this.setData({ badgeForm: null });
  },
  bfInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ badgeForm: { ...this.data.badgeForm, [field]: e.detail.value } });
  },
  bfType(e) {
    this.setData({ reqTypeIndex: Number(e.detail.value) });
  },

  async saveBadge() {
    const f = this.data.badgeForm;
    if (!f.name.trim()) {
      ui.toast('请输入徽章名称');
      return;
    }
    ui.loading('保存中...');
    try {
      await api.post('/badges', {
        name: f.name.trim(),
        icon: f.icon || '🏅',
        requirement_type: REQUIREMENT_TYPES[this.data.reqTypeIndex].v,
        requirement_value: Number(f.requirement_value) || 1,
        points_reward: Number(f.points_reward) || 20,
      });
      ui.hideLoading();
      ui.ok('徽章已创建');
      this.closeBadgeForm();
      this.loadBadges();
    } catch (e) {
      ui.hideLoading();
      ui.errMsg(e);
    }
  },

  async deleteBadge(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (!(await ui.confirm('确定删除该徽章吗？'))) return;
    try {
      await api.del(`/badges/${id}`);
      ui.ok('已删除');
      this.loadBadges();
    } catch (err) {
      ui.errMsg(err);
    }
  },
});

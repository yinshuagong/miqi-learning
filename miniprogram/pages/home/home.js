// 首页：儿童=今日概览+入口宫格；家长=学习总览
const api = require('../../utils/request');
const auth = require('../../utils/auth');
const fmt = require('../../utils/format');
const ui = require('../../utils/ui');

const CHILD_GRID = [
  { icon: '✏️', text: '每日一练', url: 'tab:/pages/practice/practice' },
  { icon: '📋', text: '任务打卡', url: 'tab:/pages/checkin/checkin', seg: 'tasks' },
  { icon: '⭐', text: '习惯打卡', url: 'tab:/pages/checkin/checkin', seg: 'habits' },
  { icon: '📕', text: '错题本', url: '/pages/wrong-questions/wrong-questions' },
  { icon: '🦊', text: '宠物乐园', url: 'tab:/pages/pet/pet' },
  { icon: '💰', text: '积分明细', url: '/pages/points/points' },
  { icon: '🎁', text: '兑换商城', url: 'tab:/pages/pet/pet', seg: 'redeem' },
  { icon: '🏅', text: '徽章成就', url: 'tab:/pages/profile/profile', seg: 'badges' },
];

Page({
  data: {
    isChild: true,
    user: null,
    avatarChar: '?',
    // ---- 儿童端 ----
    grid: CHILD_GRID,
    tasks: [],
    taskDone: 0,
    taskTotal: 0,
    habitDone: 0,
    habitTotal: 0,
    pendingCount: 0,
    pet: null,
    notifications: [],
    unread: 0,
    // ---- 家长端 ----
    children: [],
    currentChildId: 0,
    reportMode: 'day', // day | yesterday | week | month
    reportIsRange: false,
    reportDate: '',
    report: null,
    weekBars: [],
    streaks: [],
    pendingReviews: 0,
  },

  onShow() {
    const tb = this.getTabBar && this.getTabBar();
    if (tb) tb.setSelected('/pages/home/home');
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
    this.setData({ isChild, user, avatarChar: fmt.avatarChar(user) });
    if (isChild) this.loadChild();
    else this.loadParent();
  },

  // ============ 儿童端 ============

  async loadChild() {
    const date = fmt.todayStr();
    const [tasksRes, habitsRes, notifRes] = await Promise.allSettled([
      api.get('/tasks', { date }),
      api.get('/habits'),
      api.get('/notifications', { limit: 5 }),
    ]);

    // 今日任务概览（儿童视角：today_count/pending_count/daily_limit）
    const tasks = tasksRes.status === 'fulfilled' ? tasksRes.value : [];
    const active = tasks.filter((t) => t.is_active !== false);
    const taskDone = active.filter((t) => (t.today_count || 0) + 0 >= (t.daily_limit || 1)).length;
    let pendingCount = 0;
    active.forEach((t) => (pendingCount += t.pending_count || 0));

    let habitDone = 0;
    let habitTotal = 0;
    if (habitsRes.status === 'fulfilled' && habitsRes.value && habitsRes.value.habits) {
      const hs = habitsRes.value.habits.filter((h) => h.is_active !== false);
      habitTotal = hs.length;
      habitDone = hs.filter((h) => h.checked_today).length;
      hs.forEach((h) => (pendingCount += h.pending_count || 0));
    }

    let notifications = [];
    let unread = 0;
    if (notifRes.status === 'fulfilled' && notifRes.value) {
      notifications = (notifRes.value.notifications || []).map((n) => ({
        ...n,
        timeText: fmt.dateTime(n.created_at),
      }));
      unread = notifications.filter((n) => !n.is_read).length;
    }

    this.setData({ tasks: active.slice(0, 3), taskDone, taskTotal: active.length, habitDone, habitTotal, pendingCount, notifications, unread });

    // 宠物状态（失败不影响页面）
    try {
      const petRes = await api.get('/pet');
      this.setData({ pet: petRes.pet });
    } catch (e) { /* 忽略 */ }
  },

  onGridTap(e) {
    const { url, seg } = e.currentTarget.dataset;
    if (seg) {
      if (seg === 'habits' || seg === 'tasks') getApp().globalData.checkinSeg = seg;
      if (seg === 'redeem') getApp().globalData.petSeg = 'redeem';
      if (seg === 'badges') getApp().globalData.profileSeg = 'badges';
    }
    if (url.startsWith('tab:')) {
      wx.switchTab({ url: url.slice(4) });
    } else {
      wx.navigateTo({ url });
    }
  },

  async onReadAll() {
    try {
      await api.post('/notifications/read-all', {});
      ui.ok('已全部标记已读');
      if (this.data.isChild) this.loadChild();
      else this.loadParent();
    } catch (e) {
      ui.errMsg(e);
    }
  },

  // ============ 家长端 ============

  async loadParent() {
    ui.loading();
    try {
      const res = await api.get('/auth/children');
      const children = res.children || [];
      let currentChildId = this.data.currentChildId;
      if (!children.find((c) => c.id === currentChildId)) {
        currentChildId = children.length ? children[0].id : 0;
      }
      this.setData({ children, currentChildId, reportDate: fmt.todayStr() });
      if (!currentChildId) {
        ui.hideLoading();
        return;
      }
      await this.loadParentData(currentChildId);
      ui.hideLoading();
    } catch (e) {
      ui.hideLoading();
      ui.errMsg(e);
    }
  },

  async loadParentData(childId) {
    const mode = this.data.reportMode; // day | yesterday | week | month
    const isSingleDay = mode === 'day' || mode === 'yesterday';
    const date = mode === 'yesterday' ? fmt.addDays(fmt.todayStr(), -1) : this.data.reportDate;
    const reportPromise = isSingleDay
      ? api.get('/reports/daily', { date, child_id: childId })
      : mode === 'week'
      ? api.get('/reports/weekly', { child_id: childId })
      : api.get('/reports/range', { child_id: childId, days: 30 });

    const [reportRes, reviewRes, notifRes] = await Promise.allSettled([
      reportPromise,
      api.get('/reviews', { status: 'pending' }),
      api.get('/notifications', { limit: 5 }),
    ]);

    // 报告数据：单日直接用；区间用逐日数据聚合 + 生成柱状图
    let report = null;
    let weekBars = [];
    if (reportRes.status === 'fulfilled' && reportRes.value) {
      const val = reportRes.value;
      if (isSingleDay) {
        report = val.report || null;
        this.setData({ streaks: [] });
      } else {
        const dr = val.daily_reports || [];
        const sum = (k) => dr.reduce((a, r) => a + (r[k] || 0), 0);
        const totalQ = sum('questions_answered');
        const totalC = sum('correct_count');
        report = {
          report_date: dr.length
            ? `${fmt.shortDate(dr[0].report_date)} ~ ${fmt.shortDate(dr[dr.length - 1].report_date)}`
            : '',
          questions_answered: totalQ,
          accuracy: totalQ ? Math.round((totalC * 100) / totalQ) : 0,
          study_minutes: sum('study_minutes'),
          points_earned: sum('points_earned'),
          tasks_completed: sum('tasks_completed'),
          habits_checked: sum('habits_checked'),
        };
        const max = Math.max(1, ...dr.map((r) => r.questions_answered || 0));
        weekBars = dr.map((r) => ({
          date: fmt.shortDate(r.report_date),
          count: r.questions_answered || 0,
          pct: Math.round(((r.questions_answered || 0) / max) * 100),
        }));
        // 习惯坚持只在周报里有
        this.setData({ streaks: mode === 'week' ? (val.habit_streaks || []).slice(0, 5) : [] });
      }
    }

    let pendingReviews = 0;
    if (reviewRes.status === 'fulfilled' && reviewRes.value) {
      pendingReviews = reviewRes.value.total || 0;
    }
    let notifications = [];
    let unread = 0;
    if (notifRes.status === 'fulfilled' && notifRes.value) {
      notifications = (notifRes.value.notifications || []).map((n) => ({
        ...n,
        timeText: fmt.dateTime(n.created_at),
      }));
      unread = notifications.filter((n) => !n.is_read).length;
    }
    this.setData({ report, weekBars, pendingReviews, notifications, unread });
  },

  /** 切换 今日/昨日/近7天/近30天 */
  setReportMode(e) {
    const m = e.currentTarget.dataset.m;
    if (m === this.data.reportMode) return;
    this.setData({ reportMode: m, reportIsRange: m === 'week' || m === 'month' });
    if (this.data.currentChildId) this.loadParentData(this.data.currentChildId);
  },

  /** 今日模式选日期 */
  onDatePick(e) {
    const d = e.detail.value;
    if (d === this.data.reportDate) return;
    this.setData({ reportDate: d });
    if (this.data.currentChildId) this.loadParentData(this.data.currentChildId);
  },

  onChildPick(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (id === this.data.currentChildId) return;
    this.setData({ currentChildId: id });
    this.loadParentData(id);
  },

  goReview() {
    getApp().globalData.checkinSeg = 'review';
    wx.switchTab({ url: '/pages/checkin/checkin' });
  },

  onPullDownRefresh() {
    if (this.data.isChild) this.loadChild();
    else this.loadParent();
    wx.stopPullDownRefresh();
  },
});

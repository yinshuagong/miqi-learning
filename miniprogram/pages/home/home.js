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
    report: null,
    weekBars: [],
    streaks: [],
    pendingReviews: 0,
  },

  onShow() {
    const tb = this.getTabBar && this.getTabBar();
    if (tb) tb.setSelected(0);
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
      this.setData({ children, currentChildId });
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
    const [dailyRes, weekRes, reviewRes, notifRes] = await Promise.allSettled([
      api.get('/reports/daily', { date: fmt.todayStr(), child_id: childId }),
      api.get('/reports/weekly', { child_id: childId }),
      api.get('/reviews', { status: 'pending' }),
      api.get('/notifications', { limit: 5 }),
    ]);

    const report = dailyRes.status === 'fulfilled' && dailyRes.value ? dailyRes.value.report || null : null;

    // 近 7 天柱状图（按答题数）
    let weekBars = [];
    if (weekRes.status === 'fulfilled' && weekRes.value) {
      const dr = weekRes.value.daily_reports || [];
      const max = Math.max(1, ...dr.map((r) => r.questions_answered || 0));
      weekBars = dr.map((r) => ({
        date: fmt.shortDate(r.report_date),
        count: r.questions_answered || 0,
        pct: Math.round(((r.questions_answered || 0) / max) * 100),
      }));
      const streaks = (weekRes.value.habit_streaks || []).slice(0, 5);
      this.setData({ streaks });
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

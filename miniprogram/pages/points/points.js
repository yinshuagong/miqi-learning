// 积分明细：儿童=自己的流水+被扣记录；家长=按孩子查看+扣分/撤销
const api = require('../../utils/request');
const auth = require('../../utils/auth');
const fmt = require('../../utils/format');
const ui = require('../../utils/ui');

const SOURCE_TEXT = {
  task: '任务奖励',
  habit: '习惯打卡',
  answer: '答题',
  badge: '徽章奖励',
  reward: '奖励兑换',
  food: '宠物喂食',
  shop: '商城消费',
  deduct: '家长扣除',
  revert: '撤销退回',
  other: '其他',
};

Page({
  data: {
    isChild: true,
    ready: false,
    seg: 'ledger', // ledger | deduct
    childId: 0,
    children: [],
    totalPoints: 0,
    entries: [],
    records: [],
    sourceText: SOURCE_TEXT,
    // 家长扣分表单
    deductForm: null,
  },

  onLoad(query) {
    this._queryChildId = query && query.child_id ? Number(query.child_id) : 0;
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
    const isChild = user.role !== 'parent';
    this.setData({ isChild, ready: true });
    if (isChild) {
      this.loadLedger();
      this.loadRecords();
    } else {
      // 家长：优先用 query 传入的 child_id，否则让孩子选择
      const res = await api.get('/auth/children');
      const children = res.children || [];
      let childId = this._queryChildId;
      if (!children.find((c) => c.id === childId)) {
        childId = children.length ? children[0].id : 0;
      }
      this.setData({ children, childId });
      if (childId) {
        this.loadLedger();
        this.loadRecords();
      }
    }
  },

  switchSeg(e) {
    this.setData({ seg: e.currentTarget.dataset.seg });
  },

  async loadLedger() {
    try {
      const params = {};
      if (!this.data.isChild) params.child_id = this.data.childId;
      const res = await api.get('/points/ledger', params);
      this.setData({
        totalPoints: res.total_points || 0,
        entries: (res.entries || []).map((e2) => ({
          ...e2,
          sourceText: SOURCE_TEXT[e2.source_type] || e2.source_type || '其他',
          timeText: fmt.dateTime(e2.created_at),
        })),
      });
      // 同步余额到本地
      const user = auth.getUser();
      if (user && this.data.isChild && user.points !== res.total_points) {
        user.points = res.total_points;
        auth.saveSession(auth.getToken(), user);
      }
    } catch (e) {
      ui.errMsg(e);
    }
  },

  async loadRecords() {
    try {
      const res = await api.get('/points/deduct-records');
      this.setData({
        records: (res.records || []).map((r) => ({
          ...r,
          timeText: fmt.dateTime(r.created_at),
          revertedText: r.reverted_at ? fmt.dateTime(r.reverted_at) : '',
        })),
      });
    } catch (e) {
      ui.errMsg(e);
    }
  },

  onChildPick(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (id === this.data.childId) return;
    this.setData({ childId: id });
    this.loadLedger();
  },

  // ---- 家长扣分 ----
  openDeduct() {
    ui.lockTabbar();
    this.setData({ deductForm: { points: '', reason: '' } });
  },
  closeDeduct() {
    ui.unlockTabbar();
    this.setData({ deductForm: null });
  },
  dfInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ deductForm: { ...this.data.deductForm, [field]: e.detail.value } });
  },

  async saveDeduct() {
    const f = this.data.deductForm;
    const pts = Number(f.points);
    if (!pts || pts <= 0) {
      ui.toast('请输入要扣除的积分');
      return;
    }
    if (!(await ui.confirm(`确定从孩子积分中扣除 ${pts} 分吗？`))) return;
    ui.loading();
    try {
      await api.post('/points/deduct', {
        child_id: this.data.childId,
        points: pts,
        reason: f.reason || '家长扣除积分',
      });
      ui.hideLoading();
      ui.ok('已扣除');
      this.closeDeduct();
      this.loadLedger();
      this.loadRecords();
    } catch (e) {
      ui.hideLoading();
      ui.errMsg(e);
    }
  },

  async revertDeduct(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (!(await ui.confirm('撤销后积分会退回给孩子，确定吗？'))) return;
    try {
      await api.post(`/points/deduct/${id}/revert`, {});
      ui.ok('已撤销退回');
      this.loadLedger();
      this.loadRecords();
    } catch (err) {
      ui.errMsg(err);
    }
  },
});

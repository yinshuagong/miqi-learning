// 宠物页：儿童=宠物互动/商城/积分兑换；家长=奖励商品管理/兑换审核
const api = require('../../utils/request');
const auth = require('../../utils/auth');
const ui = require('../../utils/ui');

const STATUS_TEXT = {
  pending: '待审核',
  approved: '已通过',
  rejected: '已拒绝',
  done: '已兑现',
  cancelled: '已取消',
};

Page({
  data: {
    isChild: true,
    ready: false,
    user: null,
    // ---- 儿童端 ----
    seg: 'pet', // pet | shop | redeem
    pet: null,
    shopItems: [],
    shopTab: 'food', // food | dress
    rewards: [],
    redemptions: [],
    statusText: STATUS_TEXT,
    // ---- 家长端 ----
    pseg: 'redeem', // redeem | goods
    rewardForm: null,
    editingRewardId: 0,
  },

  onShow() {
    const tb = this.getTabBar && this.getTabBar();
    if (tb) tb.setSelected('/pages/pet/pet');
    // 首页宫格可携带目标 seg
    const app = getApp();
    if (app.globalData.petSeg) {
      const seg = app.globalData.petSeg;
      app.globalData.petSeg = '';
      if (seg === 'redeem') {
        this.setData(this.data.isChild || !this.data.ready ? { seg: 'redeem' } : { pseg: 'redeem' });
      }
    }
    this.boot();
  },

  async boot() {
    try {
      const user = await auth.ensureLogin();
      if (!user) return;
      getApp().setUser(user);
      const isChild = user.role !== 'parent';
      this.setData({ isChild, ready: true, user });
      if (isChild) this.loadChild();
      else this.loadParent();
    } catch (e) {
      ui.errMsg(e, '登录失败，请检查网络');
    }
  },

  switchSeg(e) {
    const seg = e.currentTarget.dataset.seg;
    this.setData({ seg });
    if (seg === 'pet') this.loadPet();
    else if (seg === 'shop') this.loadShop();
    else this.loadRedeem();
  },

  updatePoints(remaining) {
    const user = auth.getUser();
    if (user) {
      user.points = remaining;
      auth.saveSession(auth.getToken(), user);
      getApp().setUser(user);
    }
  },

  // ============ 儿童端 ============

  async loadChild() {
    const seg = this.data.seg;
    if (seg === 'pet') this.loadPet();
    else if (seg === 'shop') this.loadShop();
    else this.loadRedeem();
  },

  async loadPet() {
    try {
      const res = await api.get('/pet');
      this.setData({ pet: res.pet });
    } catch (e) {
      ui.errMsg(e);
    }
  },

  async loadShop() {
    try {
      const res = await api.get('/pet/items');
      const items = (res.items || []).map((it) => ({
        ...it,
        typeIcon: it.type === 'food' ? '🍖' : it.type === 'skin' ? '🎨' : '🎩',
        typeName: it.type === 'food' ? '食物' : it.type === 'skin' ? '皮肤' : '饰品',
        effectText: it.effect && it.effect.hunger ? `饱食度 +${it.effect.hunger}` : '装扮',
      }));
      this.setData({ shopItems: items });
    } catch (e) {
      ui.errMsg(e);
    }
  },

  setShopTab(e) {
    this.setData({ shopTab: e.currentTarget.dataset.t });
  },

  async interact() {
    try {
      ui.loading('陪玩中...');
      const res = await api.post('/pet/interact', {});
      ui.hideLoading();
      ui.ok(`${this.data.pet.name} 开心极了！+5 经验`);
      this.setData({ pet: res.pet });
    } catch (e) {
      ui.hideLoading();
      ui.errMsg(e);
    }
  },

  async feed(e) {
    const id = Number(e.currentTarget.dataset.id);
    try {
      ui.loading('喂食中...');
      const res = await api.post('/pet/feed', { item_id: id });
      ui.hideLoading();
      this.updatePoints(res.remaining_points);
      ui.ok(`吃饱啦！（- ${res.points_spent} 分）`);
      this.setData({ pet: res.pet });
      if (this.data.seg === 'shop') this.loadShop();
    } catch (err) {
      ui.hideLoading();
      ui.errMsg(err);
    }
  },

  async purchase(e) {
    const id = Number(e.currentTarget.dataset.id);
    const item = this.data.shopItems.find((x) => x.id === id);
    if (!(await ui.confirm(`确定用 ${item.price} 分兑换「${item.name}」吗？购买后自动装备。`))) return;
    try {
      ui.loading('购买中...');
      const res = await api.post(`/pet/items/${id}/purchase`, {});
      ui.hideLoading();
      this.updatePoints(res.remaining_points);
      ui.ok(res.message || '购买成功');
      this.loadShop();
    } catch (err) {
      ui.hideLoading();
      ui.errMsg(err);
    }
  },

  async equip(e) {
    const id = Number(e.currentTarget.dataset.id);
    try {
      const res = await api.post(`/pet/items/${id}/equip`, {});
      ui.ok(res.message || '已装备');
      this.loadShop();
    } catch (err) {
      ui.errMsg(err);
    }
  },

  async loadRedeem() {
    try {
      const [rewardsRes, redemptionsRes] = await Promise.all([
        api.get('/rewards'),
        api.get('/rewards/redemptions'),
      ]);
      this.setData({
        rewards: Array.isArray(rewardsRes) ? rewardsRes.filter((r) => r.is_active !== false) : [],
        redemptions: (Array.isArray(redemptionsRes) ? redemptionsRes : []).map((r) => ({
          ...r,
          statusText: STATUS_TEXT[r.status] || r.status,
          timeText: (r.redeemed_at || '').replace('T', ' ').slice(0, 16),
          reviewTimeText: (r.reviewed_at || '').replace('T', ' ').slice(0, 16),
        })),
      });
    } catch (e) {
      ui.errMsg(e);
    }
  },

  async redeem(e) {
    const id = Number(e.currentTarget.dataset.id);
    const reward = this.data.rewards.find((x) => x.id === id);
    if (!reward) return;
    const user = auth.getUser();
    if ((user ? user.points : 0) < reward.points) {
      ui.toast('积分不够啦，继续加油赚积分吧！');
      return;
    }
    if (!(await ui.confirm(`确定用 ${reward.points} 分兑换「${reward.title}」吗？兑换后需家长确认。`))) return;
    try {
      ui.loading('兑换中...');
      const res = await api.post(`/rewards/${id}/redeem`, {});
      ui.hideLoading();
      this.updatePoints(res.remaining_points);
      ui.ok(res.message || '兑换成功，等待家长确认');
      this.loadRedeem();
    } catch (err) {
      ui.hideLoading();
      ui.errMsg(err);
    }
  },

  // ============ 家长端 ============

  pswitch(e) {
    const pseg = e.currentTarget.dataset.seg;
    this.setData({ pseg });
    if (pseg === 'redeem') this.loadRedeem();
    else this.loadGoods();
  },

  async loadParent() {
    await this.loadRedeem();
  },

  async loadGoods() {
    try {
      const res = await api.get('/rewards');
      this.setData({ rewards: Array.isArray(res) ? res : [] });
    } catch (e) {
      ui.errMsg(e);
    }
  },

  async doRedemption(e) {
    const { id, action } = e.currentTarget.dataset;
    const tips = {
      approve: '通过后将从孩子积分中扣除，确定吗？',
      reject: '确定拒绝该兑换吗？',
      done: '确定已兑现该奖励吗？',
      cancelled: '确定取消吗？已扣的积分会退回。',
    };
    if (!(await ui.confirm(tips[action] || '确定操作吗？'))) return;
    ui.loading();
    try {
      if (action === 'done' || action === 'cancelled') {
        await api.put(`/rewards/redemptions/${id}`, { status: action });
      } else {
        await api.post(`/rewards/redemptions/${id}/${action}`, {});
      }
      ui.hideLoading();
      ui.ok('操作成功');
      this.loadRedeem();
    } catch (err) {
      ui.hideLoading();
      ui.errMsg(err);
    }
  },

  newReward() {
    ui.lockTabbar();
    this.setData({ editingRewardId: 0, rewardForm: { title: '', points: 50, icon: '🎁', description: '' } });
  },
  editReward(e) {
    const r = this.data.rewards.find((x) => x.id === Number(e.currentTarget.dataset.id));
    if (!r) return;
    ui.lockTabbar();
    this.setData({
      editingRewardId: r.id,
      rewardForm: { title: r.title, points: r.points, icon: r.icon || '🎁', description: r.description || '' },
    });
  },
  closeRewardForm() {
    ui.unlockTabbar();
    this.setData({ rewardForm: null, editingRewardId: 0 });
  },
  rfInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ rewardForm: { ...this.data.rewardForm, [field]: e.detail.value } });
  },

  async saveReward() {
    const f = this.data.rewardForm;
    if (!f.title.trim()) {
      ui.toast('请输入奖励名称');
      return;
    }
    const body = {
      title: f.title.trim(),
      points: Number(f.points) || 50,
      icon: f.icon || '🎁',
      description: f.description || undefined,
    };
    ui.loading('保存中...');
    try {
      if (this.data.editingRewardId) {
        await api.put(`/rewards/${this.data.editingRewardId}`, body);
      } else {
        await api.post('/rewards', body);
      }
      ui.hideLoading();
      ui.ok('已保存');
      this.closeRewardForm();
      this.loadGoods();
    } catch (e) {
      ui.hideLoading();
      ui.errMsg(e);
    }
  },

  async deleteReward(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (!(await ui.confirm('确定删除该奖励吗？'))) return;
    try {
      await api.del(`/rewards/${id}`);
      ui.ok('已删除');
      this.loadGoods();
    } catch (err) {
      ui.errMsg(err);
    }
  },
});

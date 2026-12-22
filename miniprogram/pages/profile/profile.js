// 我的：儿童=徽章墙/绑定码/返回家长模式/微信绑定/协议；家长=儿童账号管理/微信绑定/协议
const api = require('../../utils/request');
const auth = require('../../utils/auth');
const fmt = require('../../utils/format');
const ui = require('../../utils/ui');

const AGREEMENT = [
  { h: '服务性质', p: '「米奇学习大闯关」为个人开发、非经营性的家庭学习记录工具，免费使用，不含任何付费项目，不提供课程、培训或辅导服务。' },
  { h: '账号与监护', p: '家长注册账号后为子女创建儿童账号并负责管理；儿童账号不能独立注册。请妥善保管账号密码。' },
  { h: '收集的信息', p: '账号名、昵称、年级、学习记录；密码经 bcrypt 加密存储；小程序端收集微信标识 openid 用于登录绑定；登录日志（时间/IP/设备）留存不少于 6 个月。不收集手机号、身份证号、地理位置。' },
  { h: '信息使用与保护', p: '信息仅用于提供学习记录功能及保障账号安全，不向第三方出售或共享，无广告无营销推送。数据存储于中国大陆（腾讯云上海），全程 HTTPS 加密传输。' },
  { h: '您的权利', p: '家长可随时查看、导出、更正、删除孩子的数据；可申请注销账号（3 个工作日内处理）。投诉与反馈邮箱：780926923@qq.com' },
];

Page({
  data: {
    isChild: true,
    ready: false,
    user: null,
    avatarChar: '?',
    agreement: AGREEMENT,
    // 儿童端
    badges: [],
    badgeTotal: 0,
    badgeUnlocked: 0,
    bindCode: '',
    parentBacked: false,
    backPassword: '',
    // 家长端
    children: [],
    expandedChildId: 0,
    childBindCodes: {},
    createForm: null,
    editingChild: null, // { id, nickname, grade_level }
    // 通用
    showAgreement: false,
  },

  onShow() {
    const tb = this.getTabBar && this.getTabBar();
    if (tb) tb.setSelected('/pages/profile/profile');
    const app = getApp();
    if (app.globalData.profileSeg) {
      const seg = app.globalData.profileSeg;
      app.globalData.profileSeg = '';
      if (seg === 'badges' && (this.data.isChild || !this.data.ready)) {
        this.setData({ showAgreement: false });
        this.openBadges();
      }
    }
    this.boot();
  },

  openBadges() {
    // 徽章以展开区块展示：滚动到徽章区（简单处理：直接加载数据，wxml 常显）
    this.loadBadges();
  },

  async boot() {
    try {
      const user = await auth.ensureLogin();
      if (!user) return;
      getApp().setUser(user);
      const isChild = user.role !== 'parent';
      this.setData({
        isChild,
        ready: true,
        user,
        avatarChar: fmt.avatarChar(user),
        parentBacked: isChild && auth.hasParentSession(),
      });
      if (isChild) {
        this.loadBadges();
        this.loadMyBindCode();
      } else {
        this.loadChildren();
      }
    } catch (e) {
      ui.errMsg(e, '登录失败，请检查网络');
    }
  },

  // ============ 儿童端 ============

  async loadBadges() {
    try {
      const res = await api.get('/badges');
      this.setData({
        badges: res.badges || [],
        badgeTotal: res.total || 0,
        badgeUnlocked: res.unlocked || 0,
      });
    } catch (e) { /* 静默 */ }
  },

  async loadMyBindCode() {
    try {
      const res = await api.get('/auth/my-bind-code');
      this.setData({ bindCode: res.bind_code || '' });
    } catch (e) { /* 静默 */ }
  },

  async resetMyBindCode() {
    if (!(await ui.confirm('重置后旧的绑定码失效，确定吗？'))) return;
    try {
      const res = await api.post('/auth/my-bind-code/reset', {});
      this.setData({ bindCode: res.bind_code });
      ui.ok('已重置');
    } catch (e) {
      ui.errMsg(e);
    }
  },

  copyBindCode() {
    if (!this.data.bindCode) return;
    wx.setClipboardData({ data: this.data.bindCode });
  },

  onBackPwdInput(e) {
    this.setData({ backPassword: e.detail.value });
  },

  /** 儿童模式 → 返回家长模式（用备份的家长 token 验密码；verify-password 故意返回 400 非 401） */
  async backToParent() {
    const { backPassword, parentBacked } = this.data;
    if (!parentBacked) {
      ui.toast('本设备没有备份的家长会话');
      return;
    }
    if (!backPassword) {
      ui.toast('请输入家长模式密码');
      return;
    }
    ui.loading('验证中...');
    try {
      await api.withToken(auth.getParentToken(), 'POST', '/auth/verify-password', {
        data: { password: backPassword },
      });
      auth.restoreParentSession();
      getApp().setUser(auth.getUser());
      ui.hideLoading();
      ui.ok('已返回家长模式');
      setTimeout(() => wx.reLaunch({ url: '/pages/home/home' }), 500);
    } catch (e) {
      ui.hideLoading();
      ui.errMsg(e, '密码错误');
    }
  },

  async unbindWx() {
    if (!(await ui.confirm('解绑后重新打开小程序需要重新绑定账号，确定吗？'))) return;
    try {
      await api.post('/auth/wx/unbind', {});
      ui.ok('已解除微信绑定');
    } catch (e) {
      ui.errMsg(e);
    }
  },

  async logout() {
    if (!(await ui.confirm('退出后将清除本机登录信息，确定吗？'))) return;
    auth.clearSession();
    auth.clearParentSession();
    getApp().setUser(null);
    wx.reLaunch({ url: '/pages/home/home' });
  },

  // ============ 家长端：儿童账号管理 ============

  openReminders() {
    wx.navigateTo({ url: '/pages/reminders/reminders' });
  },

  async loadChildren() {
    try {
      const res = await api.get('/auth/children');
      this.setData({ children: res.children || [], expandedChildId: 0 });
    } catch (e) {
      ui.errMsg(e);
    }
  },

  toggleChild(e) {
    const id = Number(e.currentTarget.dataset.id);
    this.setData({ expandedChildId: this.data.expandedChildId === id ? 0 : id });
  },

  newChild() {
    ui.lockTabbar();
    this.setData({ createForm: { username: '', nickname: '', password: '', grade_level: 1 } });
  },
  closeCreate() {
    ui.unlockTabbar();
    this.setData({ createForm: null });
  },
  cfInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ createForm: { ...this.data.createForm, [field]: e.detail.value } });
  },
  cfGrade(e) {
    this.setData({ createForm: { ...this.data.createForm, grade_level: Number(e.detail.value) + 1 } });
  },

  async createChild() {
    const f = this.data.createForm;
    if (!f.username.trim() || !f.nickname.trim() || !f.password) {
      ui.toast('请填写完整信息');
      return;
    }
    if (f.password.length < 6) {
      ui.toast('密码至少 6 位');
      return;
    }
    ui.loading('创建中...');
    try {
      await api.post('/auth/children', {
        username: f.username.trim(),
        nickname: f.nickname.trim(),
        password: f.password,
        grade_level: f.grade_level,
      });
      ui.hideLoading();
      ui.ok('创建成功');
      this.closeCreate();
      this.loadChildren();
    } catch (e) {
      ui.hideLoading();
      ui.errMsg(e);
    }
  },

  startEditChild(e) {
    const c = this.data.children.find((x) => x.id === Number(e.currentTarget.dataset.id));
    if (!c) return;
    this.setData({ editingChild: { id: c.id, nickname: c.nickname, grade_level: c.grade_level || 1 } });
  },
  ecInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ editingChild: { ...this.data.editingChild, [field]: e.detail.value } });
  },
  ecGrade(e) {
    this.setData({ editingChild: { ...this.data.editingChild, grade_level: Number(e.detail.value) + 1 } });
  },
  cancelEditChild() {
    this.setData({ editingChild: null });
  },

  async saveChild() {
    const c = this.data.editingChild;
    if (!c.nickname.trim()) {
      ui.toast('昵称不能为空');
      return;
    }
    try {
      await api.put(`/auth/children/${c.id}`, { nickname: c.nickname.trim(), grade_level: c.grade_level });
      ui.ok('已保存');
      this.setData({ editingChild: null });
      this.loadChildren();
    } catch (e) {
      ui.errMsg(e);
    }
  },

  async showChildCode(e) {
    const id = Number(e.currentTarget.dataset.id);
    try {
      const res = await api.get(`/auth/children/${id}/bind-code`);
      const childBindCodes = { ...this.data.childBindCodes, [id]: res.bind_code };
      this.setData({ childBindCodes });
      wx.setClipboardData({ data: res.bind_code });
    } catch (err) {
      ui.errMsg(err);
    }
  },

  async resetChildCode(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (!(await ui.confirm('重置后旧绑定码失效，确定吗？'))) return;
    try {
      const res = await api.post(`/auth/children/${id}/reset-bind-code`, {});
      const childBindCodes = { ...this.data.childBindCodes, [id]: res.bind_code };
      this.setData({ childBindCodes });
      ui.ok('已重置');
    } catch (err) {
      ui.errMsg(err);
    }
  },

  /** 家长切换到该孩子的儿童模式 */
  async switchToChild(e) {
    const c = this.data.children.find((x) => x.id === Number(e.currentTarget.dataset.id));
    if (!c) return;
    if (!(await ui.confirm(`切换到 ${c.nickname} 的儿童模式？家长会话会在本设备备份。`))) return;
    try {
      ui.loading();
      auth.saveParentSession();
      const res = await api.post(`/auth/switch/${c.id}`, {});
      auth.saveSession(res.token, res.user);
      auth.resetBoot();
      getApp().setUser(res.user);
      ui.hideLoading();
      ui.ok(`已切换为 ${c.nickname}`);
      setTimeout(() => wx.reLaunch({ url: '/pages/home/home' }), 500);
    } catch (err) {
      ui.hideLoading();
      // 切换失败恢复备份标记（未真正切换则清掉备份）
      auth.clearParentSession();
      ui.errMsg(err);
    }
  },

  viewChildPoints(e) {
    const id = Number(e.currentTarget.dataset.id);
    wx.navigateTo({ url: `/pages/points/points?child_id=${id}` });
  },

  async deleteChild(e) {
    const c = this.data.children.find((x) => x.id === Number(e.currentTarget.dataset.id));
    if (!c) return;
    if (!(await ui.confirm(`删除 ${c.nickname} 的账号将同时删除其全部学习记录，且不可恢复！确定吗？`))) return;
    try {
      await api.del(`/auth/children/${c.id}`);
      ui.ok('已删除');
      this.loadChildren();
    } catch (err) {
      ui.errMsg(err);
    }
  },

  toggleAgreement() {
    this.setData({ showAgreement: !this.data.showAgreement });
  },
});

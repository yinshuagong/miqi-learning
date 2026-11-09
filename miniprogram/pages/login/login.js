// 绑定账号页：微信首次使用时，输入已有账号（家长/孩子）完成绑定
const api = require('../../utils/request');
const auth = require('../../utils/auth');
const ui = require('../../utils/ui');

Page({
  data: {
    username: '',
    password: '',
    submitting: false,
  },

  onLoad() {
    // 票据由 ensureLogin 在未绑定时放入 globalData
    const app = getApp();
    if (!app.globalData.bindTicket) {
      // 直接进入本页（无票据）→ 重新走一次微信登录获取
      this.fetchTicket();
    }
  },

  async fetchTicket() {
    try {
      wx.login({
        success: async (res) => {
          if (!res.code) return;
          const r = await api.post('/auth/wx/login', { code: res.code });
          if (r.status === 'need_bind') {
            getApp().globalData.bindTicket = r.bind_ticket;
          } else if (r.status === 'bound') {
            // 已绑定（理论上不会走到这），直接回首页
            auth.saveSession(r.token, r.user);
            auth.resetBoot();
            wx.reLaunch({ url: '/pages/home/home' });
          }
        },
      });
    } catch (e) {
      // 静默失败，等用户提交时再提示
    }
  },

  onInput(e) {
    this.setData({ [e.currentTarget.dataset.field]: e.detail.value });
  },

  async onSubmit() {
    const { username, password, submitting } = this.data;
    if (submitting) return;
    if (!username || !password) {
      ui.toast('请输入用户名和密码');
      return;
    }
    const ticket = getApp().globalData.bindTicket;
    if (!ticket) {
      ui.toast('绑定会话已过期，请重新进入小程序');
      return;
    }

    this.setData({ submitting: true });
    ui.loading('绑定中...');
    try {
      const res = await api.post('/auth/wx/bind', {
        bind_ticket: ticket,
        username,
        password,
      });
      getApp().globalData.bindTicket = '';
      auth.saveSession(res.token, res.user);
      auth.resetBoot();
      getApp().setUser(res.user);
      ui.hideLoading();
      ui.ok('绑定成功');
      setTimeout(() => wx.reLaunch({ url: '/pages/home/home' }), 600);
    } catch (e) {
      ui.hideLoading();
      this.setData({ submitting: false });
      ui.errMsg(e, '绑定失败，请检查用户名和密码');
    }
  },
});

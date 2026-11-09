// 小程序入口 app.js
const auth = require('./utils/auth');
const api = require('./utils/request');

App({
  globalData: {
    user: null,       // 当前登录用户（与 storage 的 miqi_user 同步）
    bindTicket: '',   // 微信绑定票据（未绑定时由 /auth/wx/login 返回）
  },

  onLaunch() {
    // 注册 401 处理：清会话后回首页，由首页 ensureLogin 重新走微信登录
    api.setUnauthorizedHandler(() => {
      auth.clearSession();
      this.globalData.user = null;
      wx.reLaunch({ url: '/pages/home/home' });
    });
  },

  setUser(user) {
    this.globalData.user = user;
  },
});

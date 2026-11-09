// UI 工具 ui.js：toast / loading 封装

function toast(title, icon = 'none') {
  wx.showToast({ title: title || '提示', icon, duration: 2200 });
}

function ok(title) {
  wx.showToast({ title: title || '操作成功', icon: 'success', duration: 1800 });
}

function loading(title = '加载中...') {
  wx.showLoading({ title, mask: true });
}

function hideLoading() {
  wx.hideLoading();
}

/** 统一错误提示 */
function errMsg(e, fallback = '操作失败，请重试') {
  wx.showToast({ title: (e && e.message) || fallback, icon: 'none', duration: 2500 });
}

/** 确认弹窗 */
function confirm(content, title = '提示') {
  return new Promise((resolve) => {
    wx.showModal({
      title,
      content,
      success(res) {
        resolve(!!res.confirm);
      },
      fail() {
        resolve(false);
      },
    });
  });
}

/**
 * 底部弹层开合时同步隐藏/恢复 tabBar。
 * tabBar 是框架独立层级，永远压在页面弹窗之上，只能用 API 隐藏。
 */
function lockTabbar() {
  wx.hideTabBar({ fail: () => {} });
}

function unlockTabbar() {
  wx.showTabBar({ fail: () => {} });
}

module.exports = { toast, ok, loading, hideLoading, errMsg, confirm, lockTabbar, unlockTabbar };

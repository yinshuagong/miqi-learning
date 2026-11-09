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
 * 注意：绝不能调 wx.hideTabBar/showTabBar——custom 模式下这些 API 会把原生占位
 * tabBar 渲染出来，造成双条 tabBar。只做组件级 hidden 开关。
 */
function toggleTabbarHidden(hidden) {
  const pages = getCurrentPages();
  const page = pages[pages.length - 1];
  if (page && typeof page.getTabBar === 'function') {
    const tb = page.getTabBar();
    if (tb) tb.setData({ hidden });
  }
}

function lockTabbar() {
  toggleTabbarHidden(true);
}

function unlockTabbar() {
  toggleTabbarHidden(false);
}

module.exports = { toast, ok, loading, hideLoading, errMsg, confirm, lockTabbar, unlockTabbar };

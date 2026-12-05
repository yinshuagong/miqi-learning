// 自定义 tabBar：按角色渲染不同菜单（原生 tabBar 无法动态切换）
const auth = require('../utils/auth');

// 两个角色共用同一组页面路径（app.json tabBar.list 固定 5 个），仅图标/文字不同
const TABS = {
  child: [
    { icon: '🏠', text: '首页', path: '/pages/home/home' },
    { icon: '✏️', text: '练习', path: '/pages/practice/practice' },
    { icon: '✅', text: '打卡', path: '/pages/checkin/checkin' },
    { icon: '🦊', text: '宠物', path: '/pages/pet/pet' },
    { icon: '😊', text: '我的', path: '/pages/profile/profile' },
  ],
  parent: [
    { icon: '📊', text: '总览', path: '/pages/home/home' },
    { icon: '📋', text: '审核', path: '/pages/checkin/checkin' },
    { icon: '📚', text: '题库', path: '/pages/practice/practice' },
    { icon: '🎁', text: '商城', path: '/pages/pet/pet' },
    { icon: '😊', text: '我的', path: '/pages/profile/profile' },
  ],
};

Component({
  data: {
    selected: 0,
    role: 'child',
    tabs: TABS.child,
    hidden: false, // 底部弹层打开时由页面置 true（wx.hideTabBar 对 custom 模式不可靠）
  },

  lifetimes: {
    attached() {
      this.refresh();
    },
  },

  methods: {
    /**
     * 各页面 onShow 调用：传入页面路径，按当前角色解析高亮项。
     * （不能传固定下标——两个角色 tab 顺序不同，家长在打卡页应高亮「审核」而非「题库」）
     */
    setSelected(pagePath) {
      this.refresh(() => {
        const idx = this.data.tabs.findIndex((t) => t.path === pagePath);
        this.setData({ selected: idx < 0 ? 0 : idx });
      });
    },

    refresh(callback) {
      const role = auth.isParent() ? 'parent' : 'child';
      if (role !== this.data.role) {
        this.setData({ role, tabs: TABS[role] }, callback);
      } else if (callback) {
        callback();
      }
    },

    onTabTap(e) {
      const index = Number(e.currentTarget.dataset.index);
      const path = this.data.tabs[index].path;
      if (index === this.data.selected) return;
      wx.switchTab({ url: path });
    },
  },
});

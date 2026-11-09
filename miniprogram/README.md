# 米奇学习大闯关 - 微信小程序端

原生微信小程序，与 Web 端共用同一后端（`https://ax365.top/api`）与数据库，无独立服务端代码。

## 项目结构

```
miniprogram/
├── app.js / app.json / app.wxss     # 入口（app.json 含 custom tabBar）
├── project.config.json              # AppID: wxe623c2a47e22ae55
├── config/env.js                    # BASE_URL（默认 https://ax365.top）
├── utils/
│   ├── request.js                   # wx.request Promise 封装：Bearer 头、{success,data} 解包、401 统一处理
│   ├── auth.js                      # ensureLogin：token 校验 → wx.login 静默登录 → 未绑定跳绑定页
│   ├── format.js                    # 日期（本地 YYYY-MM-DD，与后端 ::date 口径一致）
│   └── ui.js                        # toast/loading/confirm
├── custom-tab-bar/                  # 按角色渲染：儿童(首页/练习/打卡/宠物/我的) vs 家长(总览/审核/题库/商城/我的)
└── pages/
    ├── login/            # 微信绑定页：票据 + 已有账号（用户名密码）→ /api/auth/wx/bind
    ├── home/             # 儿童=今日概览+宫格；家长=总览（日报/周报/待审核/通知）
    ├── practice/         # 儿童=每日一练（单选/判断/填空）；家长=题库管理（列表/添加/批量导入/删除）
    ├── checkin/          # 儿童=任务+习惯打卡+周统计；家长=审核中心+任务/习惯/徽章管理
    ├── pet/              # 儿童=宠物互动+商城+积分兑换；家长=兑换审核+奖励商品管理
    ├── points/           # 积分流水+扣除记录；家长可扣分/撤销（?child_id=）
    ├── wrong-questions/  # 儿童=错题/到期复习/订正（艾宾浩斯）；家长=查看/手动新增/删除
    └── profile/          # 儿童=徽章墙/绑定码/返回家长模式；家长=儿童账号管理；通用=微信解绑/协议/退出
```

## 登录设计

- `wx.login` → `POST /api/auth/wx/login {code}`：
  - openid 已绑定 → 直接返回 JWT（免密登录）
  - 未绑定 → 返回 10 分钟 `bind_ticket` → 跳 login 页输入已有账号 → `POST /api/auth/wx/bind`
- 一个微信只能绑一个账号；家长可「切换儿童模式」（备份会话到 `miqi_parent_*` storage，与 Web 端键名一致）
- JWT 7 天有效，401 自动清会话并重新走静默登录

## 本地开发

1. 微信开发者工具导入 `miniprogram/` 目录（AppID 已写入 project.config.json）
2. 详情 → 本地设置 → 勾选「不校验合法域名」
3. `config/env.js` 临时改为 `http://localhost:3000`（本地后端 + 本地 PostgreSQL）
4. 测试账号（种子）：`admin/123456`（家长）、`child1_test/123456`、`child2_test/123456`

## 上线前检查（提审材料）

- [ ] mp.weixin.qq.com → 开发管理 → 开发设置 → 服务器域名：request/uploadFile/downloadFile = `https://ax365.top`
- [ ] 用户隐私保护指引已配置（收集：微信 openid、昵称、年级、学习记录）
- [ ] 真机体验版全链路测试：绑定→登录→答题→打卡→审核→兑换→错题→切换儿童模式→解绑
- [ ] 提审备注：个人学习打卡与错题整理工具，非经营性、无支付；提供生产环境测试账号（家长+孩子，已绑定）
- [ ] 界面文案不出现「课程/教学/辅导/K12」字样（与备案口径一致：工具→效率）

## 注意事项

- `project.config.json` 的 AppSecret 永远不进仓库，只写在服务器 `/opt/miqi/backend/.env` 的 `WX_APP_SECRET`
- 后端微信登录接口：`backend/src/controllers/authController.js` 的 `wxLogin/wxBind/wxUnbind`；绑定表 `user_wechat`（迁移 010）
- 界面文案口径：用「练习/打卡/记录」，与小程序备案的「工具-效率」类目一致

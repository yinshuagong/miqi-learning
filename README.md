# 🐭 米奇学习大闯关

> 面向小学 1-6 年级学生的在线学习工作台 —— 寓教于乐，闯关成长。

---

## 📖 项目介绍

「米奇学习大闯关」是一个全栈 Web 应用，为小学 1-6 年级学生提供闯关式在线学习体验。系统包含**每日一练、任务清单、好习惯养成、错题记录、九尾狐宠物、学习报告**六大核心模块，通过积分、徽章和宠物养成机制激励孩子持续学习。

家长可以创建儿童账号、布置学习任务、查看学习报告，孩子通过完成练习和任务获取积分，用积分喂养和装扮自己的九尾狐宠物。

---

## ✨ 功能列表

### 1. 📝 每日一练（题库与答题）
- 按学科（语文、数学、英语、科学、编程）、年级、难度筛选题目
- 支持随机出题模式，每天刷新练习内容
- 答题即时自动判分，正确获得积分奖励
- 错题自动收集到错题本，支持艾宾浩斯遗忘曲线复习提醒

### 2. ✅ 任务清单（学习任务管理）
- 家长创建学习任务（阅读、做题、背诵、写作等），可设置积分奖励
- 儿童查看当日活跃任务，完成后一键打卡领取积分
- 防重复提交机制，同一任务不可重复领取积分
- 任务支持修改、删除（仅家长）

### 3. 🌱 好习惯养成（习惯打卡）
- 家长为孩子设定每日好习惯（如阅读30分钟、早睡早起、锻炼身体）
- 儿童每日打卡，系统记录连续天数
- 打卡统计：每日/每周打卡率 + 每个习惯的连续天数
- 达成打卡目标自动解锁徽章

### 4. ❌ 错题记录（错题本）
- 答题错误自动入册，家长也可手动添加错题
- 按科目、掌握状态、复习到期日筛选
- 艾宾浩斯遗忘曲线算法，智能推送到期复习错题
- 支持订正练习和标记已掌握
- 一键导出 CSV 方便打印

### 5. 🦊 九尾狐宠物（宠物养成）
- 每个儿童账号拥有一只专属九尾狐宠物
- 用积分购买食物喂食，提升宠物饱腹度和心情值
- 每日互动（抚摸、玩耍）增加亲密度，每天限3次
- 商城系统：购买装扮道具（帽子、衣服、背景等）
- 装备装扮，个性化宠物外观

### 6. 📊 学习报告（数据分析）
- **每日报告**：当日答题数、正确率、完成任务数、习惯打卡情况
- **每周报告**：一周学习汇总、错题统计、薄弱知识点分析
- 家长可查看所有孩子的报告，儿童查看自己的报告
- 学习进度可视化，帮助家长了解孩子学习状况

---

## 🛠️ 技术栈

| 层     | 技术                                      |
| ------ | ----------------------------------------- |
| 前端   | 原生 HTML / CSS / JavaScript（无框架）     |
| 后端   | Node.js 20+ / Express（ES Modules）        |
| 数据库 | PostgreSQL 15（本地 Docker `postgres:15`；生产 yum 安装 15.18） |
| 部署   | 本仓库提供 Docker Compose（`miqi-*` 容器）；**生产实际**：pm2（`miqi`）+ 宝塔 Nginx（`https://ax365.top` → `127.0.0.1:3000`），见 `docs/项目交接文档.md` §1.4／§7 |

---

## 📁 项目结构

```
miqi/
├── backend/                        # 后端 Node.js 服务
│   ├── src/
│   │   ├── server.js               # 服务启动入口
│   │   ├── app.js                  # Express 应用主文件
│   │   ├── config/
│   │   │   └── database.js         # 数据库连接池配置
│   │   ├── routes/                 # 路由定义
│   │   │   ├── auth.js             # 认证路由
│   │   │   ├── tasks.js            # 任务路由
│   │   │   ├── habits.js           # 习惯路由
│   │   │   ├── questions.js        # 题库路由
│   │   │   ├── wrongQuestions.js   # 错题路由
│   │   │   ├── pet.js              # 宠物路由
│   │   │   ├── reports.js          # 报告路由
│   │   │   └── health.js           # 健康检查路由
│   │   ├── controllers/            # 控制器（业务逻辑入口）
│   │   ├── services/               # 服务层（业务逻辑）
│   │   │   ├── pointService.js     # 积分计算
│   │   │   ├── petService.js       # 宠物逻辑
│   │   │   ├── badgeService.js     # 徽章解锁与奖励
│   │   │   └── ebbinghaus.js       # 艾宾浩斯遗忘曲线
│   │   ├── middleware/             # 中间件
│   │   │   ├── auth.js             # JWT 认证
│   │   │   ├── role.js             # 角色权限
│   │   │   ├── validator.js        # 参数校验
│   │   │   └── errorHandler.js     # 错误处理
│   │   ├── seed.js                 # 种子导入入口（npm run seed）
│   ├── db/
│   │   ├── schema.sql              # 数据库建表脚本
│   │   └── seeds/                  # 种子数据（按文件名顺序执行）
│   │       ├── 01_subjects.sql     # 科目数据
│   │       ├── 01b_topics.sql      # 一年级单元（数学/语文，显式 id 1-29）
│   │       ├── 02_questions.sql    # 题库数据（通用示例题）
│   │       ├── 02b_questions_grade1.sql # 一年级单元配套题目（147 道）
│   │       ├── 03_tasks.sql        # 任务模板
│   │       ├── 04_habits.sql       # 习惯模板
│   │       ├── 05_pet_items.sql    # 宠物商品
│   │       ├── 06_badges.sql       # 徽章定义
│   │       ├── 07_test_users.sql   # 测试账号
│   │       └── 08_rewards.sql      # 示例兑换奖励
│   ├── package.json
│   ├── package-lock.json
│   ├── .env.example                # 环境变量模板
│   ├── Dockerfile                  # 后端容器镜像
│   └── .dockerignore
├── frontend/                       # 前端静态资源
│   ├── index.html                  # 登录/首页
│   ├── demo.html                   # 功能演示页
│   ├── pages/                      # 各功能页面
│   │   ├── daily-practice.html     # 每日一练
│   │   ├── tasks.html              # 任务清单 / 任务管理（同一 URL，按角色换文案）
│   │   ├── habits.html             # 好习惯养成 / 习惯管理
│   │   ├── wrong-questions.html    # 错题记录 / 错题统计
│   │   ├── pet.html                # 九尾狐宠物 / 积分兑换
│   │   ├── points.html             # 积分明细
│   │   ├── points-deduct.html      # 积分扣除
│   │   ├── review.html             # 审核中心（家长）
│   │   ├── parent-dashboard.html   # 家长总览
│   │   ├── reminders.html          # 小爱提醒（家长）
│   │   ├── question-manage.html    # 题库管理（家长）
│   │   └── agreement.html          # 用户协议 / 隐私政策
│   ├── css/                        # 样式
│   │   ├── base.css                # 设计令牌 + 全局重置 + 工具类
│   │   ├── components.css          # 通用组件（弹窗/Toast/三态/徽章/待审核条）
│   │   ├── theme-quest.css         # 儿童端「闯关冒险」主题 + 角色尺寸层
│   │   ├── theme-flat.css          # 家长端「现代扁平」主题
│   │   └── <页面名>.css            # 各页面专属样式
│   ├── js/                         # 脚本
│   │   ├── utils/                  # api / auth / ui / helpers / theme / roleCopy
│   │   ├── components/             # nav / pet-sprite / sortable-list
│   │   └── pages/                  # 页面逻辑
│   └── sw.js                       # PWA Service Worker
├── test/
│   └── e2e/
│       ├── ui-responsive-a11y.mjs  # UI 回归（70 条：响应式/无障碍/角色文案/断点/学习时长上限）
│       ├── theme-shots.mjs         # 主题改动的像素对比工具
│       └── helpers.mjs
├── scripts/
│   ├── bump-asset-version.mjs      # 把内容哈希写进所有 HTML 的 ?v=
│   └── shot-page.mjs               # 单页截图（前后对比）
├── deploy/
│   ├── update.sh                   # 服务器更新：备份库 → 拉代码 → 装依赖 → 重启
│   └── rollback.sh                 # 回滚到上一个提交
├── docs/                           # 部署、交接、方案文档
├── nginx/
│   └── nginx.conf                  # Nginx 配置
├── docker-compose.yml              # Docker Compose 编排
└── README.md
```

> `@media` 断点只允许 `360px` / `768px` / `1024px` 三档，改错会被 UI 回归用例拦下。

---

## 🎨 前端约定

改前端之前先看这几条，都是 2026-12 那轮改造定下的，破坏它们会让回归用例变红或让线上不更新：

| 约定 | 说明 |
|---|---|
| **断点只有三档** | `360px`（极窄兜底）/ `768px`（唯一移动断点）/ `1024px`（宽屏）。写了别的数值会被 UI 回归用例「断点收敛为三档」拦下 |
| **页面留白用令牌** | 顶部 `--page-top`、底部 `--page-bottom`（已含 fixed 导航与移动端 Tab 栏高度）。不要自己写 `calc(84px + var(--safe-top))` |
| **主题只碰视觉层** | `theme-quest.css` / `theme-flat.css` 覆盖颜色、阴影、圆角、边框、背景；唯一例外是 quest 末尾的「角色尺寸层」，只允许覆盖 `--font-*` 三个字号令牌 |
| **同一 URL 多角色用文案层** | `tasks / habits / pet / wrong-questions / points` 家长与孩子共用一个页面，标题与副标题在 `js/utils/roleCopy.js` 里按角色配，页面 JS 调 `roleCopy.applyRoleCopy('tasks')` |
| **三态用 ui.js** | 加载 `ui.showLoadingState`、空 `ui.showEmpty`、错误 `ui.showError`。不要再自己拼「正在加载…」或用空状态冒充加载态 |
| **徽章几何用令牌** | `--badge-height` / `--badge-padding` / `--badge-weight`，四套历史 class（`.ui-status` / `.status-badge` / `.status-pill` / `.status-tag`）都引用它们 |
| **触控目标 44px** | 小按钮的视觉高度可以小，但热区靠 `::after { inset: -10px -4px }` 这类负内缩撑到 44px。**删规则时别把这些伪元素一起删了** |
| **按钮与卡片不用硬边阴影** | 儿童端按钮 / 卡片的投影是柔和的（`0 6px 16px`）。不要再写 `box-shadow: 0 4px 0` 这类硬边底边——它是「按钮形状向下平移的副本」，圆角小的时候左右下角会从圆角外探出直角。2026-12-09 起，见 `docs/项目交接文档.md` 13.5 |
| **覆盖主题规则要列全状态选择器** | 主题文件里留有 `:not(.checked):not(.disabled)` 这类高特异性变体，只写基础选择器压不住它们，改了等于没改。见交接文档 13.8 |
| **改完必须跑版本号脚本** | `npm run bump:assets`：把文件内容哈希写进 13 个 HTML 的 `?v=`，并自增 SW 缓存名。不跑会出现「改了没生效、刷新两次才看到」 |

**验收命令**

```bash
npm run check        # ESLint + 单元/集成测试（node --test）+ 后端脚本测试 + UI 回归 70 条
npm run test:unit    # 只跑 node --test 测试（真实 PostgreSQL 用例无库时自动跳过）
npm run lint         # 只跑 ESLint
npm run bump:assets   # 改完 css/js 必跑
```

主题或布局类改动**必须看截图，不能只看断言**（12-05 有过「断言全绿但布局竖排」的事故）：

```bash
cd frontend && python -m http.server 3004 --bind 127.0.0.1   # 另开一个终端
node test/e2e/theme-shots.mjs baseline   # 改造前拍基线
node test/e2e/theme-shots.mjs verify     # 改造后逐字节比对
```

---

## 🚀 本地开发指南

### 前置要求

- Node.js >= 18（推荐 20+）
- PostgreSQL >= 15（本地 Docker 用 `postgres:15`）
- npm 或 yarn

### 步骤

```bash
# 1. 克隆仓库
git clone <repo-url> miqi
cd miqi

# 2. 安装 PostgreSQL（如未安装）
#    macOS:  brew install postgresql@16
#    Ubuntu: sudo apt install postgresql-16
#    Windows: 从 https://www.postgresql.org/download/ 下载安装

# 3. 创建数据库
createdb miqi_learning

# 4. 导入建表脚本
psql -d miqi_learning -f backend/db/schema.sql

# 5. 安装后端依赖
cd backend
npm install

# 6. 配置环境变量
cp .env.example .env
# 编辑 backend/.env，修改数据库连接信息和 JWT 密钥：
#   DB_HOST=localhost
#   DB_PASSWORD=你的数据库密码
#   JWT_SECRET=你的JWT密钥
#   CORS_ORIGIN=http://localhost:8080

# 7. 导入种子数据（科目 / 一年级单元与题目 / 任务 / 习惯 / 商品 / 徽章 / 测试账号 / 奖励）
#    脚本按 db/seeds 文件名顺序在单个事务里执行；subjects 非空视为已初始化会直接跳过
npm run seed

# 8. 启动后端开发服务器
npm run dev
# 后端运行于 http://localhost:3000

# 9. 打开前端页面
#    方式一：用浏览器直接打开 frontend/index.html
#    方式二：用 VS Code Live Server 插件打开 frontend/ 目录
#    方式三：npx serve frontend -l 8080
```

> 也可手动按顺序执行 `backend/db/seeds/` 下的全部 `*.sql`（`01_subjects → 01b_topics → 02_questions → 02b_questions_grade1 → 03_tasks → … → 08_rewards`），效果与 `npm run seed` 相同。

---

## 🐳 Docker 部署指南

### 前置要求

- Docker >= 20.10
- Docker Compose >= 2.0

### 步骤

```bash
# 1. 确保已安装 Docker 和 Docker Compose
docker --version
docker compose version

# 2. 配置环境变量
cp backend/.env.example backend/.env
# 编辑 backend/.env，修改以下内容：
#   DB_PASSWORD=your_secure_password    （需与 docker-compose.yml 中一致）
#   JWT_SECRET=your_jwt_secret
#   CORS_ORIGIN=http://localhost

# 3. 启动全部服务（数据库 + 后端 + Nginx）
docker compose up -d --build

# 4. 查看运行状态
docker compose ps

# 5. 查看日志
docker compose logs -f              # 所有服务
docker compose logs -f backend      # 仅后端
docker compose logs -f nginx        # 仅 Nginx
docker compose logs -f postgres     # 仅数据库

# 6. 停止服务
docker compose down

# 7. 停止并删除数据卷（⚠️ 会清除所有数据）
docker compose down -v
```

> 首次启动（数据卷为空）时，postgres 容器会依次执行 `schema.sql` 与 `backend/db/seeds/` 下的全部种子文件（在 `docker-compose.yml` 中逐个挂载到 `/docker-entrypoint-initdb.d/` 顶层，带数字前缀保证顺序）。已有数据卷时不会重复执行。

### 服务端口

| 服务     | 端口 | 说明                       |
| -------- | ---- | -------------------------- |
| nginx    | 80   | 前端静态资源 + API 反向代理 |
| backend  | 3000 | Express API（通常不直接访问）|
| postgres | 5432 | PostgreSQL 数据库           |

### 访问

启动完成后，浏览器打开 **http://localhost** 即可使用。

---

## ☁️ 云服务器部署指南

> 下面是通用的 Docker 云部署方案；**米奇生产实际不用 Docker**（pm2 + 宝塔 Nginx + 原生 PostgreSQL 15，`https://ax365.top`），发布走 `git pull`，以 `docs/项目交接文档.md` §1.4 / §7 为准。

### 1. 安装 Docker 和 Docker Compose

```bash
# Ubuntu / Debian
curl -fsSL https://get.docker.com | sh
sudo systemctl enable docker

# CentOS / RHEL
sudo yum install -y docker
sudo systemctl enable --now docker
```

### 2. 克隆项目代码

```bash
git clone <repo-url> /opt/miqi
cd /opt/miqi
```

### 3. 配置环境变量

```bash
cp backend/.env.example backend/.env
vim backend/.env
```

**务必修改以下内容：**
- `JWT_SECRET` — 使用强随机字符串（如 `openssl rand -hex 32` 生成）
- `DB_PASSWORD` — 使用强密码
- `CORS_ORIGIN` — 设置为你的域名，如 `https://yourdomain.com`

同时修改 `docker-compose.yml` 中的 `POSTGRES_PASSWORD` 和 `DB_PASSWORD`，保持一致。

### 4. 启动服务

```bash
docker compose up -d --build
```

### 5. 配置域名解析

在域名服务商处添加 A 记录，将域名指向服务器 IP。

### 6. 配置 HTTPS（推荐使用 Certbot）

```bash
# 安装 Certbot
sudo apt install -y certbot

# 先停止 Nginx 释放 80 端口
docker compose stop nginx

# 申请 SSL 证书
sudo certbot certonly --standalone -d yourdomain.com

# 证书文件位于：
#   /etc/letsencrypt/live/yourdomain.com/fullchain.pem
#   /etc/letsencrypt/live/yourdomain.com/privkey.pem
```

### 7. 修改 Nginx 配置添加 SSL

在 `nginx/nginx.conf` 中添加 HTTPS 配置（参考下方 [HTTPS 配置说明](#-https-配置说明)），然后重启：

```bash
docker compose up -d
```

### 8. 设置证书自动续期

```bash
# 添加定时任务，每月自动续期
echo "0 3 1 * * certbot renew --quiet && docker compose -f /opt/miqi/docker-compose.yml restart nginx" | sudo crontab -
```

---

## 👤 默认测试账号

种子数据中预置了以下测试账号，密码统一为 `123456`：

| 角色 | 用户名        | 密码     | 说明                    |
| ---- | ------------- | -------- | ----------------------- |
| 家长 | admin         | 123456   | 家长账号（原 `parent_test`，迁移 008 已改名） |
| 儿童 | child1_test   | 123456   | 小米奇，2年级           |
| 儿童 | child2_test   | 123456   | 小果果，4年级           |

> ⚠️ 生产环境请务必修改默认密码或删除测试账号。

---

## 📡 API 接口概览

所有 API 均以 `/api` 为前缀，需登录的接口请在请求头携带 `Authorization: Bearer <token>`。

> ⚠️ 下面是早期概览，**不是完整清单**：当前路由以 `backend/src/routes/` 为准，
> 还有 `notifications`、`reports/settings`（GET/PUT）、`reminders`、`rewards`、`badges`、`points`、
> `tasks/reorder`、`habits/reorder`、`reviews`（撤销/拒绝/批量）等接口。

### 认证 `/api/auth`

| 方法   | 路径                        | 说明                           | 权限 |
| ------ | --------------------------- | ------------------------------ | ---- |
| POST   | `/api/auth/register`        | 家长注册                       | 公开 |
| POST   | `/api/auth/login`           | 登录                           | 公开 |
| POST   | `/api/auth/logout`          | 登出                           | 登录 |
| GET    | `/api/auth/me`              | 获取当前用户信息               | 登录 |
| POST   | `/api/auth/children`        | 创建儿童账号                   | 家长 |
| GET    | `/api/auth/children`        | 获取儿童列表                   | 家长 |
| DELETE | `/api/auth/children/:id`    | 删除儿童账号                   | 家长 |
| POST   | `/api/auth/switch/:childId` | 切换至儿童模式                 | 家长 |

### 任务 `/api/tasks`

| 方法   | 路径                        | 说明                           | 权限 |
| ------ | --------------------------- | ------------------------------ | ---- |
| GET    | `/api/tasks`                | 获取任务列表                   | 登录 |
| POST   | `/api/tasks`                | 创建任务                       | 家长 |
| PUT    | `/api/tasks/:id`            | 修改任务                       | 家长 |
| DELETE | `/api/tasks/:id`            | 删除任务                       | 家长 |
| POST   | `/api/tasks/:id/complete`   | 完成任务（领取积分）           | 儿童 |

### 题库 `/api/questions`

| 方法 | 路径                        | 说明                           | 权限 |
| ---- | --------------------------- | ------------------------------ | ---- |
| GET  | `/api/questions`            | 获取题目列表（筛选/随机出题）  | 登录 |
| POST | `/api/questions/:id/submit` | 提交答案（自动判分+积分+错题） | 儿童 |

### 错题 `/api/wrong-questions`

| 方法   | 路径                                | 说明                     | 权限 |
| ------ | ----------------------------------- | ------------------------ | ---- |
| GET    | `/api/wrong-questions`              | 获取错题列表（筛选）     | 登录 |
| GET    | `/api/wrong-questions/due`          | 获取到期复习错题         | 登录 |
| GET    | `/api/wrong-questions/export`       | 导出错题 CSV             | 登录 |
| POST   | `/api/wrong-questions`              | 手动新增错题             | 家长 |
| PUT    | `/api/wrong-questions/:id/mastered` | 标记错题已掌握           | 儿童 |
| POST   | `/api/wrong-questions/:id/review`   | 订正错题                 | 儿童 |
| DELETE | `/api/wrong-questions/:id`          | 删除错题                 | 家长 |

### 习惯 `/api/habits`

| 方法 | 路径                        | 说明                           | 权限 |
| ---- | --------------------------- | ------------------------------ | ---- |
| GET  | `/api/habits`               | 获取习惯列表                   | 登录 |
| GET  | `/api/habits/statistics`    | 打卡统计（每日/每周+连续天数） | 登录 |
| POST | `/api/habits/:id/checkin`   | 习惯打卡（防重复+徽章解锁）    | 儿童 |

### 宠物 `/api/pet`

| 方法 | 路径                             | 说明                     | 权限 |
| ---- | -------------------------------- | ------------------------ | ---- |
| GET  | `/api/pet`                       | 获取宠物状态             | 儿童 |
| POST | `/api/pet/feed`                  | 喂食宠物                 | 儿童 |
| POST | `/api/pet/interact`              | 与宠物互动（每日3次）    | 儿童 |
| GET  | `/api/pet/items`                 | 获取商城商品列表         | 登录 |
| POST | `/api/pet/items/:id/purchase`    | 购买商品                 | 儿童 |
| POST | `/api/pet/items/:id/equip`       | 装备装扮                 | 儿童 |

### 报告 `/api/reports`

| 方法 | 路径                  | 说明                                   | 权限 |
| ---- | --------------------- | -------------------------------------- | ---- |
| GET  | `/api/reports/daily`  | 每日学习报告                           | 登录 |
| GET  | `/api/reports/weekly` | 每周学习报告（错题统计+薄弱知识点）    | 登录 |

### 健康检查 `/api/health`

| 方法 | 路径            | 说明                 | 权限 |
| ---- | --------------- | -------------------- | ---- |
| GET  | `/api/health`   | 服务健康检查（探活） | 公开 |

---

## 💾 数据库备份与恢复

### 备份

```bash
# 导出完整数据库（结构 + 数据）
# 容器名：本 README 的 Docker Compose 是 miqi-postgres；
# 本机开发实际复用的容器常是 starbean-postgres（见 docs/新电脑环境迁移指南.md），按实际改容器名
docker exec miqi-postgres pg_dump -U miqi miqi_learning > backup.sql

# 导出为自定义压缩格式（体积更小，恢复更快）
docker exec miqi-postgres pg_dump -U miqi -Fc miqi_learning > backup.dump

# 定时备份（添加 crontab，每天凌晨3点备份）
echo "0 3 * * * docker exec miqi-postgres pg_dump -U miqi miqi_learning > /opt/backups/miqi_$(date +\%Y\%m\%d).sql" | crontab -
```

### 恢复

```bash
# 从 SQL 文件恢复
cat backup.sql | docker exec -i miqi-postgres psql -U miqi miqi_learning

# 从压缩文件恢复
docker exec -i miqi-postgres pg_restore -U miqi -d miqi_learning < backup.dump
```

---

## 📋 日志查看

```bash
# 查看所有服务日志
docker compose logs -f

# 仅查看后端日志
docker compose logs -f backend

# 仅查看 Nginx 日志（访问日志 + 错误日志）
docker compose logs -f nginx

# 仅查看数据库日志
docker compose logs -f postgres

# 查看最近 100 行日志
docker compose logs --tail 100 backend
```

---

## 🔒 HTTPS 配置说明

### 方式一：Let's Encrypt + Certbot（免费）

1. **申请证书**（参考云服务器部署指南第 6 步）

2. **修改 `nginx/nginx.conf`**，在 `http` 块内新增 443 server：

```nginx
server {
    listen 443 ssl http2;
    server_name yourdomain.com;

    ssl_certificate     /etc/letsencrypt/live/yourdomain.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/yourdomain.com/privkey.pem;

    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;
    ssl_prefer_server_ciphers on;

    # 以下配置与 80 端口一致
    root /usr/share/nginx/html;
    index index.html;
    client_max_body_size 10m;

    # 安全头
    add_header X-Frame-Options "SAMEORIGIN" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;

    # API 反向代理
    location /api/ {
        proxy_pass http://backend;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # 静态文件缓存
    location ~* \.(css|js)$ {
        expires 7d;
        add_header Cache-Control "public, immutable";
    }

    # 前端路由回退
    location / {
        try_files $uri $uri/ /index.html;
    }
}

# HTTP 自动跳转 HTTPS
server {
    listen 80;
    server_name yourdomain.com;
    return 301 https://$host$request_uri;
}
```

3. **修改 `docker-compose.yml`**，挂载证书目录：

```yaml
nginx:
  volumes:
    - ./frontend:/usr/share/nginx/html:ro
    - ./nginx/nginx.conf:/etc/nginx/nginx.conf:ro
    - /etc/letsencrypt:/etc/letsencrypt:ro    # 挂载证书
  ports:
    - "80:80"
    - "443:443"                                # 开放 443 端口
```

4. 重启 Nginx：

```bash
docker compose up -d nginx
```

### 方式二：使用自有证书

将证书文件放入项目 `nginx/ssl/` 目录，修改 `ssl_certificate` 和 `ssl_certificate_key` 路径指向挂载路径即可。

---

## 🌐 跨域配置说明

后端通过 `CORS_ORIGIN` 环境变量配置允许的跨域来源：

```bash
# 单个来源
CORS_ORIGIN=https://yourdomain.com

# 多个来源（逗号分隔）
CORS_ORIGIN=https://yourdomain.com,https://www.yourdomain.com

# 开发环境
CORS_ORIGIN=http://localhost:8080,http://localhost:3000
```

- 未设置 `CORS_ORIGIN` 时，默认允许所有来源（`origin: true`）
- 生产环境建议明确指定允许的域名
- 配置修改后需重启后端容器：`docker compose restart backend`

---

## ⚠️ 注意事项

1. **密码安全**：所有用户密码使用 bcrypt（cost=10）加密存储，不保存明文
2. **积分防刷**：所有积分计算在后端完成，前端不可篡改；完成任务和答题均有防重复提交机制
3. **数据隔离**：儿童只能访问自己的数据，家长只能访问自己创建的儿童账号数据
4. **JWT 认证**：使用 JSON Web Token 进行身份认证，默认有效期 7 天
5. **环境变量**：生产环境务必修改 `JWT_SECRET` 和数据库密码，不要使用默认值
6. **数据库初始化**：`docker-entrypoint-initdb.d` 中的脚本仅在数据卷为空（首次启动）时执行，已有数据时不会重复执行
7. **种子数据顺序**：种子文件按序号命名（`01`→`01b`→`02`→`02b`→`03`…`08`，见 `backend/db/seeds/`），PostgreSQL 按文件名字母序执行，请勿打乱顺序；也可直接 `npm run seed`（单事务按序执行，失败整体回滚）
8. **文件权限**：Nginx 以只读方式挂载前端目录，后端不暴露 `.env` 文件到镜像中

---

## 📄 License

MIT

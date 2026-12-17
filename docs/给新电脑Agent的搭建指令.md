# 给新电脑 Hermes Agent 的搭建指令（可直接执行）

> 本文件是给新电脑上的 Hermes / 任意 coding agent 看的**执行指令**。目标是：在新电脑上把「米奇学习大闯关」完整跑起来（本地开发环境 + 可部署到服务器）。请按下面步骤逐一执行，每一步都要确认成功再进下一步。

## 工作前提

- 项目目录已整目录放在 Windows 的 `D:\miqi`（含代码、`.env`、`backend/db/schema.sql`、`backend/db/seeds/`、`docs/`）
- 你的终端是 **git-bash / MSYS**（POSIX 语法，`/d/miqi` = `D:\miqi`）
- 目标跑起来：`http://localhost:3000` 首页打开、能登录、能看到题库/任务/习惯数据
- 参考文档：`D:\miqi\docs\新电脑环境迁移指南.md`（人看的说明）和 `D:\miqi\docs\server-deploy-info.md`（服务器部署）

---

## Step 0：确认环境是否存在

```bash
node -v          # 期望 ≥18，实际 24 更好；没有则先装 Node
npm -v
docker info      # 期望返回容器引擎信息；没有则先装 Docker Desktop
docker ps        # 期望有 starbean-postgres 容器（没有则看 Step 1）
```

**装 Node（Windows）**：下载安装 LTS 版 https://nodejs.org/ ；或用 winget：`winget install OpenJS.NodeJS.LTS`。
**装 Docker Desktop**：下载 https://www.docker.com/products/docker-desktop/ 安装并启动（启动要等引擎就绪几秒）。

> ⚠️ 本机 Windows 常配了失效代理 `127.0.0.1:33210`，凡是 `npm`、`curl` 连本机、`git push` 卡死的，都是它。遇到就用后面给的无代理写法。

---

## Step 1：跑本地数据库容器（如果还没有）

如果 `docker ps` 里没有 `starbean-postgres`，新建它（**名字、端口、密码必须保持这个，因为项目 .env 和脚本都写死了**）：

```bash
docker run -d --name starbean-postgres \
  -e POSTGRES_USER=starbean -e POSTGRES_PASSWORD=你的本地数据库密码 \
  -p 5432:5432 \
  --restart=always \
  postgres:15
```

等它就绪：
```bash
docker exec starbean-postgres pg_isready -U starbean   # 直到返回 accepting connections
```

## Step 2：建米奇用户和数据库

```bash
docker exec starbean-postgres psql -U starbean -c "CREATE USER miqi WITH PASSWORD '你的数据库密码';"
docker exec starbean-postgres psql -U starbean -c "CREATE DATABASE miqi_learning OWNER miqi;"
```

> 如果第二次执行报「已存在」，说明以前建过，跳过即可。

## Step 3：导入表结构 + 种子数据

先建表（表结构）：
```bash
cd /d/miqi
docker exec -i starbean-postgres psql -U miqi -d miqi_learning < backend/db/schema.sql
```

再导入种子数据（题库/任务/习惯/宠物商品/徽章/奖励等）。按文件名顺序导入，文件都在 `backend/db/seeds/`：
```bash
cd /d/miqi/backend/db/seeds
for f in 0*.sql; do
  echo "导入 $f"
  docker exec -i starbean-postgres psql -U miqi -d miqi_learning < "$f" || echo "⚠️ $f 有报错（可继续）"
done
```

**验证数据**：确认有题库和基础数据：
```bash
docker exec starbean-postgres psql -U miqi -d miqi_learning -c \
  "SELECT (SELECT count(*) FROM questions) AS 题目数, (SELECT count(*) FROM tasks) AS 任务数, (SELECT count(*) FROM habits) AS 习惯数;"
```
期望：题目数 ≥100、任务数 ≥8、习惯数 ≥8。

> ⚠️ 种子里的测试用户如果是 `parent_test`/`child1_test`，**不用删**，本地开发用现有 `admin`/`123456` 账号（见 Step 6 验证）。如果本地没有 `admin`，可让用户提供或用种子里的账号。

## Step 4：装后端依赖

```bash
cd /d/miqi/backend
http_proxy= https_proxy= npm install --registry=https://registry.npmmirror.com
```

> 如果 npm 卡死/超时，就是失效代理问题，务必用上面的无代理 + 国内镜像写法。

## Step 5：启动后端

`.env` 已随目录拷贝，**不要动它**（内含数据库连接、JWT 密钥）。启动：

```bash
cd /d/miqi/backend
node src/server.js
```

**健康检查**（另开一个终端）：
```bash
curl --noproxy '*' http://localhost:3000/api/health
```
期望返回 `{"success":true,"data":{"status":"ok"}}`。

## Step 6：网页端验证（用浏览器或无头浏览器）

- 打开 `http://localhost:3000`，首页出现登录/注册界面
- 用本地账号登录（家长 `admin`/`123456`，或根据数据库现有人验证一下）：登录后能看到「每日一练 / 任务 / 习惯 / 错题 / 宠物」导航
- 家长登录后能进「学习总览 / 任务管理 / 习惯管理 / 积分兑换 / 审核中心 / 操作记录」

## Step 7：可选的服务器部署验证

如果用户要确认能上线：
- 代码仓库：Gitee `https://gitee.com/lixx8866/dachuangguan.git`（remote 已在项目里）
- 服务器：`你的生产服务器IP`，SSH 端口 `你的SSH端口`
- 流程：本地 `env -u http_proxy -u https_proxy git push origin master` → SSH 登录服务器 → `cd /opt/miqi && ./update.sh`
- 数据库结构变更时：**先手动在服务器执行 ALTER/SQL 迁移**，再 `update.sh`
- 完整细节全在 `docs/server-deploy-info.md`

---

## 完成标准（全部满足才算搭好）

- [ ] `docker ps` 有 `starbean-postgres`，`pg_isready` 通过
- [ ] `docker exec ... -c "SELECT count(*) FROM questions"` 有数据（≥100）
- [ ] `http://localhost:3000/api/health` 返回 ok
- [ ] `http://localhost:3000` 首页打开，用 `admin`/`123456` 能登录，导航完整
- [ ] 改代码后重启：杀 3000 端口 → `node src/server.js`

## 本机踩坑速查

| 现象 | 解决 |
|------|------|
| npm/cnpm 卡死、net::ERR 超时 | 失效代理 `127.0.0.1:33210` → 用 `http_proxy= https_proxy= npm install --registry=https://registry.npmmirror.com` |
| `curl localhost:3000` 返回 000 | 被代理劫持 → 加 `--noproxy '*'` |
| `git push` 卡死/被劫持 | `env -u http_proxy -u https_proxy git push origin master` |
| 页面改了没反应 | 改 JS/CSS 后要在 HTML 里更新 `?v=YYYYMMDD` 版本号（项目铁律） |
| 数据库日期错位 | 项目约定：日期一律用本地字符串 `YYYY-MM-DD` + SQL 里 `::date`，别依赖 DB 时区 |
| 端口被占 | 杀 3000：`PID=$(netstat -ano | grep ":3000" | grep LISTENING | awk '{print $5}' | head -1); [ -n "$PID" ] && powershell -Command "Stop-Process -Id $PID -Force"` |

## 一句话给新 agent

> 你就是一个「一键开箱」的部署者：装 Docker + Node → 起容器建库 → 导 schema + seeds → npm install → 启动 → 健康检查通过即完成。所有命令都在这份文件里，按顺序跑，别跳步，遇到报错用速查表排查。

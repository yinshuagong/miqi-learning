# 米奇学习大闯关 - 云服务器部署文档

> 部署目标：腾讯云轻量服务器（OpenCloudOS / RHEL 系），原生 Node.js + PostgreSQL + pm2 方案（不用 Docker，国内拉镜像慢）。
> 部署日期：2026-08-06 · 服务器 IP：你的生产服务器IP
>
> **2026-12-18 注**：本文为首次部署留档（当时用 IP:3000 直连）。**当前发布与入口以 `docs/项目交接文档.md` §1.4 / §7 为准**：`https://ax365.top`（宝塔 Nginx 反代 3000）、`git pull` + `pm2 restart miqi` 发布、改 css/js 先 `npm run bump:assets`、新迁移必须指定文件名（不能裸跑 `npm run migrate`）。

## 1. 架构总览

```
用户浏览器（电脑/手机）
        │  http://<服务器IP>:3000
        ▼
┌─────────────────────────────┐
│  pm2 托管的 Node.js 服务     │  /opt/miqi/backend
│  (Express + 前端静态文件)    │  pm2 进程名: miqi
└──────────────┬──────────────┘
               │  127.0.0.1:5432 (PostgreSQL)
               ▼
┌─────────────────────────────┐
│  PostgreSQL 15.18 (yum安装) │  systemctl 托管
│  数据库: miqi_learning      │  用户: miqi / 你的数据库密码
└─────────────────────────────┘
```

- **代码同步**：本地 `D:\miqi`（开发）→ Gitee 私有仓库 `dachuangguan` → 服务器 `/opt/miqi`（生产）
- **进程守护**：pm2（崩溃自动重启、开机自启）
- **数据库**：服务器原生 PostgreSQL（yum 安装，systemd 托管，开机自启）

## 2. 前置条件

| 项 | 要求 |
|----|------|
| 服务器 | 腾讯云轻量 2核4G 及以上，OpenCloudOS/RHEL 系 |
| 服务器软件 | Node.js ≥ 20、git、pm2（`npm i -g pm2`） |
| 域名/端口 | 无域名可用 IP:3000；有域名可配 Nginx 反代 80 |
| 防火墙 | 腾讯云安全组 + 服务器 iptables 放行 3000（本项目实测安全组已放行） |
| Gitee | 私有仓库一个 + 私人令牌（projects 权限） |

## 3. 首次部署步骤（完整记录）

### 3.1 本地：初始化 git 并推送

```bash
cd D:/miqi
git init
# .gitignore 必须包含 node_modules/ 和 .env（密码不提交）
git add -A && git commit -m "初始提交"
# 清掉 Windows 代理环境变量再推送（重要！）
env -u http_proxy -u https_proxy -u HTTP_PROXY -u HTTPS_PROXY -u all_proxy -u ALL_PROXY git push -u origin master
```

> ⚠️ **Windows 代理坑**：本机 git push 会被 `ALL_PROXY` 等环境变量劫持（127.0.0.1:33210），必须 `env -u` 全清。

### 3.2 服务器：安装软件

```bash
# Node.js（如未装）：用 nvm 或官方二进制
# PostgreSQL（yum 源自带 15.x，国内快，推荐）
yum install -y postgresql-server postgresql
postgresql-setup --initdb
systemctl start postgresql && systemctl enable postgresql

# 全局工具
npm i -g pm2
```

### 3.3 服务器：克隆代码 + 建库

```bash
# 克隆（令牌方式一次性拉取，后续用 .git-credentials）
git clone https://<用户名>:<私人令牌>@gitee.com/<用户名>/<仓库>.git /opt/miqi

# 建库建用户（pg_hba 默认 ident，需改密码认证）
sudo -u postgres psql -c "CREATE USER miqi WITH PASSWORD '你的数据库密码';"
sudo -u postgres psql -c "CREATE DATABASE miqi_learning OWNER miqi;"
sed -i 's/127.0.0.1\/32            ident/127.0.0.1\/32            scram-sha-256/; s/::1\/128                 ident/::1\/128                 scram-sha-256/' /var/lib/pgsql/data/pg_hba.conf
systemctl restart postgresql
# 验证: PGPASSWORD=你的数据库密码 psql -h 127.0.0.1 -U miqi -d miqi_learning -c "SELECT 1;"
```

### 3.4 服务器：导入表结构 + 种子数据

```bash
cd /opt/miqi/backend/db
export PGPASSWORD=你的数据库密码
psql -h 127.0.0.1 -U miqi -d miqi_learning -f schema.sql
for f in seeds/0*.sql; do psql -h 127.0.0.1 -U miqi -d miqi_learning -f "$f"; done
# 验证: SELECT count(*) FROM users/questions/subjects...
```

### 3.5 服务器：配置 .env 并启动

```bash
cd /opt/miqi/backend
cp .env.example .env
# 修改 .env：
#   DB_HOST=127.0.0.1
#   DB_PASSWORD=你的数据库密码
#   NODE_ENV=production
#   JWT_SECRET=<openssl rand -hex 32 生成>

# npm 用国内源
npm config set registry https://registry.npmmirror.com
npm install --no-audit --no-fund

# pm2 启动 + 开机自启
pm2 start src/server.js --name miqi
pm2 save
pm2 startup systemd -u root --hp /root
```

### 3.6 git 凭据安全化（重要）

```bash
cd /opt/miqi
# 仓库 URL 中去掉令牌（避免 .git/config 明文暴露）
git remote set-url origin https://gitee.com/<用户名>/<仓库>.git
# 令牌存入独立凭据文件（权限 600）
echo "https://<用户名>:<私人令牌>@gitee.com" > ~/.git-credentials
chmod 600 ~/.git-credentials
git config --global credential.helper store
```

### 3.7 创建更新脚本

```bash
cat > /opt/miqi/update.sh << 'EOF'
#!/bin/bash
set -e
cd /opt/miqi
echo "[1/3] 拉取最新代码..."
git pull origin master
echo "[2/3] 安装依赖..."
cd backend && npm install --no-audit --no-fund
echo "[3/3] 重启服务..."
pm2 restart miqi
pm2 save
echo "✅ 更新完成"
EOF
chmod +x /opt/miqi/update.sh
```

## 4. 日常更新流程（以后每次发布）

```bash
# ① 本地（开发机）：
git add -A && git commit -m "更新说明"
env -u http_proxy -u https_proxy -u HTTP_PROXY -u HTTPS_PROXY -u all_proxy -u ALL_PROXY git push

# ② 服务器（一条命令）：
cd /opt/miqi && ./update.sh
```

**注意**：数据库变更（schema/种子）不包含在 update.sh 里，需手动执行：
```bash
cd /opt/miqi/backend/db && PGPASSWORD=你的数据库密码 psql -h 127.0.0.1 -U miqi -d miqi_learning -f <变更文件>.sql
```

## 5. 常用运维命令

| 操作 | 命令 |
|------|------|
| 查看服务状态 | `pm2 status` / `pm2 logs miqi` |
| 重启服务 | `pm2 restart miqi` |
| 数据库备份 | `PGPASSWORD=你的数据库密码 pg_dump -h 127.0.0.1 -U miqi miqi_learning > backup_$(date +%F).sql` |
| 数据库恢复 | `PGPASSWORD=你的数据库密码 psql -h 127.0.0.1 -U miqi -d miqi_learning < backup.sql` |
| PostgreSQL 状态 | `systemctl status postgresql` |

## 6. 踩坑记录

| 坑 | 现象 | 解决 |
|----|------|------|
| 种子密码哈希错误 | 测试账号登录提示"用户名或密码错误" | 种子 `07_test_users.sql` 里的 bcrypt 哈希是示例值（"password"），需用后端同款 bcrypt 重新生成 123456 哈希 UPDATE |
| SSH 终端中文乱码 | psql 插入中文报 `invalid byte sequence for encoding "UTF8"` | 不要通过 SSH 粘贴中文 SQL；写 seed 文件 → git push → 服务器 `git pull` 后 `psql -f` 执行（UTF-8 无损） |
| 服务器时区 | 任务按日期显示可能差 8 小时 | `timedatectl set-timezone Asia/Shanghai` |
| 端口不通 | 公网无法访问 3000 | 检查腾讯云安全组（控制台）+ 服务器 iptables/firewalld |

## 7. 完整部署验证清单

```bash
curl http://<IP>:3000/api/health                # {"success":true,...}
curl -X POST http://<IP>:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"parent_test","password":"123456"}'   # 返回 token
```


# 腾讯云服务器部署信息（米奇学习大闯关项目实际使用）

> 用途：给其他 Agent 部署新项目时参考。本文档记录了这台服务器上**已验证可用的**环境、连接方式、部署流程与踩坑经验。
>
> **2026-12-18 核对更新**：本机 `~/.ssh/id_ed25519` 已授权到服务器（`ssh -p 你的SSH端口 root@你的生产服务器IP` 免密可用）；
> 入口为 `https://ax365.top`（宝塔 Nginx 443 → `127.0.0.1:3000`，80→443 跳转），3000 仍可公网直连；
> 发布改为 `git pull` +（后端改动时）`pm2 restart miqi`，改 css/js 前先跑 `npm run bump:assets`。

## 1. 服务器基础信息

| 项目 | 值 |
|------|-----|
| 云厂商 | 腾讯云轻量应用服务器 |
| IP | `你的生产服务器IP` |
| 配置 | 4核4G、3M带宽、40GB硬盘 |
| 系统 | OpenCloudOS（RHEL 系，yum 可用） |
| SSH 端口 | **你的SSH端口**（原 22 已关闭） |
| SSH 用户 | root |
| 密码 | 用户提供，**不落盘**；本机 `~/.ssh/id_ed25519` 已授权（免密可用） |
| 面板 | 宝塔面板（BT-Panel 已装） |
| 防火墙 | 端口放行由用户在腾讯云控制台操作（勿在服务器上改 iptables） |

**SSH 连接命令：**
```bash
ssh -T -o StrictHostKeyChecking=no -o ConnectTimeout=15 -p 你的SSH端口 root@你的生产服务器IP
# 输入密码后进入交互 shell；每条命令带 `; exit` 结尾可自动断开
```

## 2. 已装软件（全部原生安装，非 Docker）

| 软件 | 版本 | 说明 |
|------|------|------|
| Node.js | v24.16.0 | nvm 或系统安装 |
| npm | 11.13.0 | 用国内镜像：`npm install --registry=https://registry.npmmirror.com` |
| pm2 | 7.0.1 | 进程管理 |
| PostgreSQL | 15.18 | yum 安装，**时区 Asia/Shanghai** |
| nginx | 已装 | 宝塔管理；80→443 跳转，443 反代 `127.0.0.1:3000`（`https://ax365.top`，acme.sh 证书） |
| git | 有 | 仓库用 gitee |

## 3. 数据库（PostgreSQL）

```bash
export PGPASSWORD=你的数据库密码
psql -h 127.0.0.1 -U miqi -d miqi_learning
```

- 库：`miqi_learning`（owner: miqi / 你的数据库密码）
- 连接：仅本地 `127.0.0.1:5432`（未开公网）
- **时区是 Asia/Shanghai**（与本地开发 Docker 容器的 UTC 不同——代码里日期一律用本地时间字符串 + `::date` 比较，不依赖 DB 时区）
- 新建库：`CREATE USER xxx WITH PASSWORD '...'; CREATE DATABASE yyy OWNER xxx;`

## 4. 米奇项目部署结构（可复制的范式）

| 项目 | 值 |
|------|-----|
| 代码目录 | `/opt/miqi`（git 仓库，remote = `https://gitee.com/lixx8866/dachuangguan.git`） |
| 后端目录 | `/opt/miqi/backend` |
| pm2 进程名 | `miqi`（cwd: /opt/miqi/backend） |
| 启动命令 | `node src/server.js`（package.json `"start"`） |
| 端口 | 3000（本机监听；公网入口为 443 反代，3000 仍可直连） |
| 更新脚本 | `/opt/miqi/update.sh`（见下） |
| 回滚脚本 | `/opt/miqi/rollback.sh`（update.sh 提示存在） |
| 数据库备份 | 每次 update 自动 `pg_dump` 到 `/opt/miqi/backups/db_<时间戳>.sql` |

**update.sh 实际内容（部署更新流程）：**
```bash
#!/bin/bash
# 备份数据库 → 拉代码 → 装依赖 → 重启
set -e
cd /opt/miqi
echo "[0/4] 备份数据库..."
BK_DIR=/opt/miqi/backups
mkdir -p $BK_DIR
BK_FILE=$BK_DIR/db_$(date +%Y%m%d_%H%M%S).sql
export PGPASSWORD=你的数据库密码
pg_dump -h 127.0.0.1 -U miqi miqi_learning > $BK_FILE
echo "    ✅ 已备份: $BK_FILE ($(du -h $BK_FILE | cut -f1))"
echo "[1/4] 拉取最新代码..."
git pull origin master
echo "[2/4] 安装依赖..."
cd backend && npm install --no-audit --no-fund
echo "[3/4] 重启服务..."
pm2 restart miqi
pm2 save
echo "[4/4] 健康检查..."
sleep 3
curl -s -m 5 http://localhost:3000/api/health | grep -q '"status":"ok"' && echo "    ✅ 服务正常" || echo "    ⚠️ 健康检查未通过，请查看: pm2 logs miqi"
echo "✅ 更新完成"
echo "   如需回滚: ./rollback.sh"
```

**部署新版本的标准流程：**
1. 本地改代码 → `git push` 到 gitee 仓库
2. SSH 登录服务器执行：`cd /opt/miqi && ./update.sh`
3. 有数据库结构变更时，**先手动执行 ALTER/SQL 迁移**（`psql -h 127.0.0.1 -U miqi -d miqi_learning < migration.sql`）再 update.sh

## 5. 踩坑经验（重要）

1. **SSH 密码交互**：密码由用户提供、不落盘；Agent 会话每次手动输入
2. **中文乱码**：SSH 会话里直接跑含中文的 SQL 会乱码——把 SQL 写到文件再 `psql < file.sql`
3. **npm 慢/失败**：服务器直连 npm 源可能慢，用 `--registry=https://registry.npmmirror.com`
4. **防火墙**：端口放行必须在腾讯云控制台（安全组）操作；服务器上 iptables/firewalld 别动
5. **pm2 管理**：`pm2 restart miqi`、`pm2 logs miqi`、`pm2 save`
6. **时区**：PG 时区 Asia/Shanghai；代码日期处理用本地时间字符串，不依赖 DB 时区
7. **健康检查**：http://localhost:3000/api/health 返回 `{"status":"ok"}` 即服务正常
8. **本机访问**：`curl localhost:3000` 时注意加 `--noproxy '*'`（Windows 代理干扰）
9. **服务器上还有其它项目**：pm2 里还有 `canteen`（/opt/canteen）——别动它的进程

## 6. 常用运维命令速查

```bash
# 看服务状态
pm2 list
pm2 logs miqi --lines 50

# 数据库
export PGPASSWORD=你的数据库密码
psql -h 127.0.0.1 -U miqi -d miqi_learning -c "SELECT 1;"

# 端口
ss -tlnp | grep -E ':3000|:80'

# 更新
cd /opt/miqi && ./update.sh
```

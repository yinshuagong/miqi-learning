#!/bin/bash
# 米奇学习大闯关 - 服务器更新脚本（带自动备份）
# 用法: ./update.sh
# 功能: 备份数据库 → 拉代码 → 装依赖 → 重启
set -e
cd /opt/miqi

echo "[0/4] 备份数据库..."
BK_DIR=/opt/miqi/backups
mkdir -p $BK_DIR
BK_FILE=$BK_DIR/db_$(date +%Y%m%d_%H%M%S).sql
# 数据库密码从 backend/.env 读取，避免在脚本里写明文
DB_PASSWORD="${DB_PASSWORD:-$(grep -E '^DB_PASSWORD=' backend/.env | tail -n1 | cut -d= -f2-)}"
: "${DB_PASSWORD:?未读取到 DB_PASSWORD，请检查 backend/.env}"
export PGPASSWORD="$DB_PASSWORD"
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

#!/bin/bash
# 米奇学习大闯关 - 服务器回滚脚本
# 用法: ./rollback.sh          # 回滚到上一个已提交版本
#       ./rollback.sh <版本号> # 回滚到指定版本（git log 查看）
# 功能: 代码回退 + 重启服务（数据库不变，自动备份在 backups/）
set -e
cd /opt/miqi

TARGET="${1:-HEAD~1}"
echo "目标版本: $TARGET (当前: $(git rev-parse --short HEAD))"

# 确认
read -p "确认回滚? (y/n): " ans
[ "$ans" = "y" ] || { echo "已取消"; exit 1; }

echo "[1/2] 回退代码..."
git reset --hard $TARGET

echo "[2/2] 重启服务..."
cd backend && npm install --no-audit --no-fund >/dev/null 2>&1
pm2 restart miqi
pm2 save
sleep 3
curl -s -m 5 http://localhost:3000/api/health | grep -q '"status":"ok"' && echo "✅ 回滚完成，服务正常" || echo "⚠️ 服务异常，查看: pm2 logs miqi"

echo "提示: 数据库未被改动。如需恢复数据库，用 backups/ 里的备份文件。"

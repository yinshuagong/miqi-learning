@echo off
chcp 65001 >nul
title 米奇学习大闯关 - 本地启动
echo ============================================
echo   米奇学习大闯关 - 本地开发环境启动
echo ============================================
echo.

echo [1/3] 检查 Docker 引擎（数据库依赖）...
docker info >nul 2>&1
if %errorlevel% neq 0 (
    echo    ⚠️ Docker 未运行，正在启动 Docker Desktop...
    start "" "C:\Program Files\Docker\Docker\Docker Desktop.exe"
    echo    等待引擎就绪（最多 60 秒）...
    set /a tries=0
    :waitdocker
    timeout /t 3 /nobreak >nul
    set /a tries+=1
    docker info >nul 2>&1
    if %errorlevel% neq 0 (
        if %tries% lss 20 goto waitdocker
        echo    ❌ Docker 启动超时，请手动打开 Docker Desktop 后重试
        pause
        exit /b 1
    )
    echo    ✅ Docker 就绪
) else (
    echo    ✅ Docker 已运行
)

echo [2/3] 等待数据库容器就绪...
docker start starbean-postgres >nul 2>&1
:waitdb
docker exec starbean-postgres pg_isready >nul 2>&1
if %errorlevel% neq 0 (
    timeout /t 2 /nobreak >nul
    goto waitdb
)
echo    ✅ 数据库就绪

echo [3/3] 启动米奇服务...
cd /d D:\miqi\backend
start "" http://localhost:3000
node src/server.js

pause

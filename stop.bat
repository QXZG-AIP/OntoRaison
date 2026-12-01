@echo off
chcp 65001 >nul
rem 停止：清理 local 残留进程并 docker compose down（数据卷保留）。
where node >nul 2>nul || (echo [x] 未找到 node，请先安装 Node.js ^>= 22.13：https://nodejs.org & exit /b 1)
node "%~dp0scripts\dev.mjs" stop

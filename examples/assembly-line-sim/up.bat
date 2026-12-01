@echo off
chcp 65001 >nul
setlocal EnableExtensions
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo ✗ 找不到 node。请先在仓库根目录运行 install.bat。
  exit /b 1
)

node "%~dp0scripts\up.mjs" %*
exit /b %errorlevel%

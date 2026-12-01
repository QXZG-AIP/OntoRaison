@echo off
chcp 65001 >nul
setlocal EnableExtensions
rem 一键启动：start.bat [local|docker]，逻辑全部在 scripts\dev.mjs。
rem 安装 Node、依赖和技能请用 install.bat；缺失时本脚本只提示，不自行安装。

set "REQUIRED_MAJOR=22"
set "REQUIRED_MINOR=13"
if "%~1"=="" (set "DEV_MODE=local") else (set "DEV_MODE=%~1")

call :check_node
if %errorlevel%==0 goto :run
echo [start] 未检测到 Node ^>= %REQUIRED_MAJOR%.%REQUIRED_MINOR%，请先运行 install.bat 完成环境与依赖安装。
exit /b 1

:run
node "%~dp0scripts\dev.mjs" %DEV_MODE%
exit /b %errorlevel%

rem ---------- 检测：node 存在且 >= 22.13 返回 0 ----------
:check_node
where node >nul 2>nul || exit /b 1
set "NV="
for /f "delims=" %%i in ('node -v 2^>nul') do set "NV=%%i"
if not defined NV exit /b 1
set "NV=%NV:~1%"
for /f "tokens=1,2 delims=." %%a in ("%NV%") do (set "NMAJ=%%a" & set "NMIN=%%b")
if %NMAJ% GTR %REQUIRED_MAJOR% exit /b 0
if %NMAJ% EQU %REQUIRED_MAJOR% if %NMIN% GEQ %REQUIRED_MINOR% exit /b 0
exit /b 1

@echo off
chcp 65001 >nul
setlocal EnableExtensions
rem 一键安装：install.bat [options]。Node、依赖、构建、技能。
rem 干净机器无需预装 Node：node 缺失或 < 22.13 时，本脚本先经 winget/官方 MSI 装好再安装。

set "REQUIRED_MAJOR=22"
set "REQUIRED_MINOR=13"
set "NODE_MSI_VERSION=24.16.0"

call :check_node
if %errorlevel%==0 goto :run
call :install_node || exit /b 1

:run
node "%~dp0scripts\install.mjs" %*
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

rem ---------- 引导安装：优先 winget，回退官方 MSI 静默 ----------
:install_node
echo [install] 未检测到 node ^>= %REQUIRED_MAJOR%.%REQUIRED_MINOR%，开始安装 Node（会弹一次管理员授权）…
set "NODE_DIR=%ProgramFiles%\nodejs"
set "NODE_CMD=%NODE_DIR%\node.exe"
where winget >nul 2>nul
if errorlevel 1 goto :install_msi
echo [install] 通过 winget 安装 Node LTS，请等待安装完成…
winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
if not errorlevel 1 goto :verify_installed
rem 机器上已有旧版 Node 时 install 会拒绝，转 upgrade
echo [install] 尝试通过 winget 升级已有的 Node…
winget upgrade -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
if not errorlevel 1 goto :verify_installed
echo [install] winget 安装失败，回退官方 MSI…
goto :install_msi

:install_msi
set "MSI_ARCH=x64"
if /I "%PROCESSOR_ARCHITECTURE%"=="ARM64" set "MSI_ARCH=arm64"
set "MSI_URL=https://nodejs.org/dist/v%NODE_MSI_VERSION%/node-v%NODE_MSI_VERSION%-%MSI_ARCH%.msi"
echo [install] 下载 %MSI_URL%
echo [install] 下载后将安装 Node。若系统弹出授权窗口，请确认后等待…
powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; $dir=Join-Path $env:TEMP ('ontoraison-node-' + [Guid]::NewGuid().ToString('N')); $null=New-Item -ItemType Directory -Path $dir; try { $msi=Join-Path $dir 'node.msi'; Invoke-WebRequest -UseBasicParsing -Uri $env:MSI_URL -OutFile $msi; $quoted=([char]34).ToString() + $msi + [char]34; $process=Start-Process msiexec.exe -Wait -PassThru -Verb RunAs -ArgumentList '/i',$quoted,'/qn','/norestart'; if ($process.ExitCode -notin 0,3010) { throw ('Node MSI 退出码 ' + $process.ExitCode) } } finally { try { Remove-Item -LiteralPath $dir -Recurse -Force } catch { Write-Warning ('Could not remove temporary directory: ' + $dir) } }"
if errorlevel 1 (
  echo [install] Node 下载或安装失败，请检查上方错误后重试。
  exit /b 1
)
goto :verify_installed

:verify_installed
if not exist "%NODE_CMD%" (
  echo [install] 安装命令已完成，但仍未找到 %NODE_CMD%，请重新打开终端再试。
  exit /b 1
)
rem 当前会话 PATH 不会自动刷新，显式注入 nodejs 目录（install.mjs 还要用 npm）
set "PATH=%NODE_DIR%;%PATH%"
echo [install] Node 安装完成：
"%NODE_CMD%" -v
exit /b 0

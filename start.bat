@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title 旅游地图 - 启动
echo.
echo    ============================================
echo       旅游地图  .  深度旅行导览
echo       2026 华灿奖  /  融·合
echo    ============================================
echo    启动完成后会自动打开网页；若未弹出，请访问：
echo        http://127.0.0.1:5173/
echo.

rem Prefer the bundled portable Node.js so the app opens even when Node.js is
rem not installed on this machine and there is no network access.
rem This only changes PATH inside this launcher window; it does not touch
rem system environment variables or any other software.
rem If tools\runtime is missing, the system Node.js is used as before.
set "TRAVEL_MAP_RUNTIME=%~dp0tools\runtime"
if exist "%TRAVEL_MAP_RUNTIME%\node.exe" set "PATH=%TRAVEL_MAP_RUNTIME%;%PATH%"

where node >nul 2>nul
if errorlevel 1 (
  echo 未找到 Node.js。请安装 Node.js LTS，或确认 tools\runtime 文件夹完整保留。
  echo 下载地址：https://nodejs.org/
  pause
  exit /b 1
)
where npm >nul 2>nul
if errorlevel 1 (
  echo 未找到 npm。请修复或重新安装 Node.js LTS，或确认 tools\runtime 文件夹完整保留。
  pause
  exit /b 1
)
node -e "const v=process.versions.node.split('.').map(Number); process.exit(Number(v[0]===20?v[1]<9:v[0]<20))"
if errorlevel 1 (
  echo 需要 Node.js 20.9 或更新版本，请安装 Node.js LTS。
  pause
  exit /b 1
)
if not exist "node_modules\express\package.json" goto install
if not exist "node_modules\vite\package.json" goto install
if not exist "node_modules\typescript\package.json" goto install
if not exist "node_modules\tsx\package.json" goto install
if not exist "node_modules\concurrently\package.json" goto install
goto launch
:install
echo 首次运行需要联网安装依赖，请等待完成。
call npm ci
if errorlevel 1 (
  echo 依赖安装失败。请检查网络或上面的报错，然后重新运行。
  pause
  exit /b 1
)
:launch
node tools\start.mjs
set "TRAVEL_MAP_START_RESULT=%ERRORLEVEL%"
if not "%TRAVEL_MAP_START_RESULT%"=="0" pause
exit /b %TRAVEL_MAP_START_RESULT%

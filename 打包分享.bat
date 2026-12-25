@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
title 旅游地图 - 打包分享
where node >nul 2>nul
if errorlevel 1 (
  echo 未找到 Node.js。请先安装 Node.js LTS。
  pause
  exit /b 1
)
echo 1. 完整源码包：含图标与便携运行时，不含项目依赖（node_modules）。
echo 2. 本轮变更包：仅含相对基线新增和修改的文件，以及删除清单。
echo.
echo 离线交付给老师：请直接复制整个项目文件夹，保留 node_modules
echo 和 tools\runtime；这样对方无需安装 Node.js、也无需联网。
echo.
choice /c 12 /n /t 30 /d 1 /m "选择 1 或 2；30 秒后默认生成完整包："
if errorlevel 255 exit /b 1
if errorlevel 2 goto changes
if errorlevel 1 goto full
exit /b 1
:full
node tools\package.mjs
goto done
:changes
node tools\package.mjs --changes
:done
set "TRAVEL_MAP_PACKAGE_RESULT=%ERRORLEVEL%"
pause
exit /b %TRAVEL_MAP_PACKAGE_RESULT%

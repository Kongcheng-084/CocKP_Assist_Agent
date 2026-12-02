@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo 请先安装 Node.js 24，再双击此文件。
  pause
  exit /b 1
)
if not exist ".env" (
  node server/setup.mjs
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
echo 启动后请在浏览器打开 http://localhost:4176
node server/start.mjs
pause

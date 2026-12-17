@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Node.js 22 以降をインストールしてください: https://nodejs.org/
  pause
  exit /b 1
)
if not exist "dist\server.mjs" (
  call npm run build
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
node.exe dist\server.mjs --open %*
if errorlevel 1 pause

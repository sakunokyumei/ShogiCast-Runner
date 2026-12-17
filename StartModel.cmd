@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Please install Node.js 22 or later.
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
node.exe dist\server.mjs %*
if errorlevel 1 pause

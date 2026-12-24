@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 20+ is required. & pause & exit /b 1)
if not exist node_modules (
  echo Installing dependencies...
  call npm install || (echo Dependency installation failed. & pause & exit /b 1)
)
call npm run dev -- --open

@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js not found. Install it from nodejs.org & pause & exit /b 1)
if not exist node_modules (
  echo First run: installing helper files...
  call npm install --omit=dev
)
node server.js
pause

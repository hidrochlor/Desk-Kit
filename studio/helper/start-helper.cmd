@echo off
cd /d "%~dp0"
rem The site's wp-content is three folders up from the path used to run this file (through
rem a junction too: cmd keeps the junction path, Node would resolve the real folder).
if not defined DESK_CWD for %%I in ("%~dp0..\..\..") do if exist "%%~fI\plugins\desk-studio" set "DESK_CWD=%%~fI"
where node >nul 2>nul || (echo Node.js not found. Install it from nodejs.org & pause & exit /b 1)
if not exist node_modules (
  echo First run: installing helper files...
  call npm install --omit=dev
)
node server.js
pause

@echo off
title Musta-SHARE server
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 18+ is required: https://nodejs.org & pause & exit /b)
set ADMIN_USER=admin
set /p ADMIN_PASSWORD=Choose the admin password (at least 10 characters): 
set RESET_ADMIN=1
set /p ANTHROPIC_API_KEY=Anthropic API key for the live AI (press Enter to skip): 
start "" cmd /c "ping -n 4 127.0.0.1 >nul & start http://localhost:3000/admin"
echo.
echo Public site: http://localhost:3000/   Admin: http://localhost:3000/admin   (user: admin)
echo Close this window to stop the server.
node server.js
pause

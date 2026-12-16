@echo off
cd /d "%~dp0"
where node >nul 2>nul || (
  echo Instaluje Node.js...
  winget install -e --id OpenJS.NodeJS.LTS
  echo Zamknij to okno i uruchom START.bat jeszcze raz.
  pause
  exit /b
)
set MCPANEL_LOOP=1
:start
node panel.js
if %errorlevel%==42 goto start
pause

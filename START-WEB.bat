@echo off
setlocal
cd /d "%~dp0"
if not exist node_modules\vite\bin\vite.js (
  call SETUP.bat --no-pause
  if errorlevel 1 goto failed
)
echo NextOrder 2.3.3 - open http://localhost:5173 in the same browser.
echo Keep this window open while using the app.
call npm run dev
if errorlevel 1 goto failed
exit /b 0
:failed
echo The web server could not start. Read the error above.
echo If port 5173 is in use, stop the older NextOrder server with Ctrl+C first.
pause
exit /b 1

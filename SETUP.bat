@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24 LTS from https://nodejs.org and run this file again.
  goto failed
)
node scripts\check-node.mjs
if errorlevel 1 goto failed
call npm ci
if errorlevel 1 goto failed
echo.
echo NextOrder setup is complete. Double-click START-WEB.bat to open development mode.
if not "%~1"=="--no-pause" pause
exit /b 0
:failed
echo.
echo Setup stopped. Read the error above. No APK was created by this step.
if not "%~1"=="--no-pause" pause
exit /b 1

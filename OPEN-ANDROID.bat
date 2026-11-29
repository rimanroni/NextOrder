@echo off
setlocal
cd /d "%~dp0"
if not exist node_modules\@capacitor\cli\bin\capacitor (
  call SETUP.bat --no-pause
  if errorlevel 1 goto failed
)
call npm run android:open
if errorlevel 1 goto failed
exit /b 0
:failed
echo Android Studio could not be opened. Read the error above.
pause
exit /b 1

@echo off
setlocal
cd /d "%~dp0"
if not exist node_modules\@capacitor\cli\bin\capacitor (
  call SETUP.bat --no-pause
  if errorlevel 1 goto failed
)
echo Building the web files and a bundled Android debug APK...
call npm run android:debug
if errorlevel 1 goto failed
echo.
echo APK ready: artifacts\NextOrder-2.3.2-debug.apk
pause
exit /b 0
:failed
echo.
echo The build stopped. No new APK is confirmed. Read the error above.
echo Android Studio with SDK 36 and JDK 21 is required. See README-BANGLA.md.
pause
exit /b 1

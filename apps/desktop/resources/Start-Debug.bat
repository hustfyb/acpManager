@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ============================================
echo  acpManager DEBUG launcher
echo ============================================
echo.
echo This starts acpManager with ACP_DEBUG=1.
echo Logs are written to several places:
echo   %%TEMP%%\acpManager-debug.log
echo   %%USERPROFILE%%\acpManager-debug.log
echo   %%APPDATA%%\acpManager\logs\main.log
echo.
echo After it exits (or if the window never shows),
echo copy those log files and send them back.
echo ============================================
echo.

set ACP_DEBUG=1
set ELECTRON_ENABLE_LOGGING=1
set ELECTRON_ENABLE_STACK_DUMPING=1

if not exist "acpManager.exe" (
  echo ERROR: acpManager.exe not found in:
  echo   %CD%
  echo Put Start-Debug.bat next to acpManager.exe
  pause
  exit /b 1
)

echo Starting: %CD%\acpManager.exe --debug
echo.

acpManager.exe --debug
set ERR=%ERRORLEVEL%

echo.
echo ============================================
echo Process exited with code: %ERR%
echo.
echo Looking for log files...
echo.

if exist "%TEMP%\acpManager-debug.log" (
  echo --- %TEMP%\acpManager-debug.log ---
  type "%TEMP%\acpManager-debug.log"
  echo.
) else (
  echo (no %%TEMP%%\acpManager-debug.log yet)
)

if exist "%USERPROFILE%\acpManager-debug.log" (
  echo --- %USERPROFILE%\acpManager-debug.log ---
  type "%USERPROFILE%\acpManager-debug.log"
  echo.
)

if exist "%APPDATA%\acpManager\logs\main.log" (
  echo --- %APPDATA%\acpManager\logs\main.log ---
  type "%APPDATA%\acpManager\logs\main.log"
  echo.
)

echo.
echo If the window never appeared, zip the log files above and share them.
pause
exit /b %ERR%

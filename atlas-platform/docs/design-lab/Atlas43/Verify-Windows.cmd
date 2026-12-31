@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
node --version
node lab/check.cjs && node optimizer/replay.mjs
if errorlevel 1 goto fail
echo OK - Open Atlas-4.3.html
pause
exit /b 0
:fail
echo Check the error above. Node 24 is required.
pause
exit /b 1

@echo off
setlocal
cd /d "%~dp0"
set "ATLAS_RUN_TOKEN="
set "OUTPUT=runs\demo-%RANDOM%-%RANDOM%"
node atlas.mjs run --cases cases\billing.jsonl --out "%OUTPUT%"
set "RESULT=%ERRORLEVEL%"
if exist "%OUTPUT%\report.html" start "" "%OUTPUT%\report.html"
if not "%RESULT%"=="0" pause
exit /b %RESULT%

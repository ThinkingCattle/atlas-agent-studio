@echo off
setlocal
cd /d "%~dp0"
set "CASES=cases\billing.jsonl"
if not "%~1"=="" set "CASES=%~f1"
if not defined ATLAS_URL set "ATLAS_URL=http://127.0.0.1:3000"
if not defined ATLAS_PROJECT set "ATLAS_PROJECT=Atlas43Lab"
if not defined ATLAS_AGENT set "ATLAS_AGENT=EnterpriseCare43"
if not defined ATLAS_WORKERS set "ATLAS_WORKERS=4"
set "OUTPUT=runs\studio-%RANDOM%-%RANDOM%"
node atlas.mjs run --cases "%CASES%" --url "%ATLAS_URL%" --project "%ATLAS_PROJECT%" --agent "%ATLAS_AGENT%" --out "%OUTPUT%" --concurrency "%ATLAS_WORKERS%" --timeout 120000
set "RESULT=%ERRORLEVEL%"
if exist "%OUTPUT%\report.html" start "" "%OUTPUT%\report.html"
if not "%RESULT%"=="0" pause
exit /b %RESULT%

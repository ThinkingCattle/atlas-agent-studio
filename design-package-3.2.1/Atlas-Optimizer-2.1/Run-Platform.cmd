@echo off
setlocal
cd /d "%~dp0"
if not defined AGENT_EVAL_BINDING set "AGENT_EVAL_BINDING=atlas.binding.json"
if not defined ATLAS_WORKERS set "ATLAS_WORKERS=2"
if not defined ATLAS_CASES set "ATLAS_CASES=cases\billing.jsonl"
if not "%~1"=="" set "ATLAS_CASES=%~f1"
if not defined AGENT_EVAL_TOKEN goto :missing
if not defined AGENT_EVAL_JUDGE goto :missing
set "OUTPUT=runs\eval-%RANDOM%-%RANDOM%"
node atlas.mjs eval --cases "%ATLAS_CASES%" --binding "%AGENT_EVAL_BINDING%" --judge "%AGENT_EVAL_JUDGE%" --concurrency "%ATLAS_WORKERS%" --out "%OUTPUT%"
set "RESULT=%ERRORLEVEL%"
if exist "%OUTPUT%\report.html" start "" "%OUTPUT%\report.html"
if not "%RESULT%"=="0" pause
exit /b %RESULT%
:missing
echo Set AGENT_EVAL_TOKEN and AGENT_EVAL_JUDGE first. See Agent-Eval.md.
pause
exit /b 2

@echo off
setlocal
cd /d "%~dp0"
node memory/cli.js export DEMO output/team-pack
if errorlevel 1 goto failed
echo OK: output\team-pack.zip
pause
exit /b 0
:failed
echo First run node memory/cli.js recover DEMO output/optimization.json data
pause
exit /b 1

@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
node -e "if (Number(process.versions.node.split('.')[0]) < 24) process.exit(1)"
if errorlevel 1 goto neednode
node tools/build.js && node --test tests/core.test.js tests/optimizer.test.js tests/memory.test.js && node tools/demo.js && node optimizer/cli.js demo && node tools/candidate.js
if errorlevel 1 goto failed
echo OK. See output and docs.
pause
exit /b 0
:neednode
echo Install Node.js 24 or newer and reopen this window.
:failed
echo Validation failed. See messages above.
pause
exit /b 1

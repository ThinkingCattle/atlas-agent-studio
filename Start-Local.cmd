@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul || goto :neednode
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)" || goto :neednode
if not exist "node_modules\quickjs-emscripten\package.json" (
  call npm ci || goto :fail
)
if not exist "dist\index.html" (
  call npm run build || goto :fail
)
echo Local validation with demo model only. Open the URL shown below.
node src\local.js
if errorlevel 1 goto :fail
exit /b 0
:neednode
echo Install Node.js 24 LTS with npm from https://nodejs.org/ first.
:fail
pause
exit /b 1

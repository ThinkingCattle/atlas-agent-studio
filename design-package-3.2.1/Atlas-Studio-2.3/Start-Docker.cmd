@echo off
setlocal
cd /d "%~dp0"
docker info >nul 2>nul || goto :docker
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 24 ? 0 : 1)" || goto :node
if not exist "node_modules\express\package.json" call npm ci
if errorlevel 1 goto :fail
if not exist "dist\index.html" call npm run build
if errorlevel 1 goto :fail
set "ATLAS_ENGINE=docker"
set "ATLAS_IMAGE=atlas-sandbox:local"
call npm run sandbox:build || goto :fail
node src\server.js
if errorlevel 1 goto :fail
exit /b 0
:docker
echo Start Docker Desktop with Linux containers first.
goto :fail
:node
echo Install Node.js 24 LTS and npm first.
:fail
pause
exit /b 1

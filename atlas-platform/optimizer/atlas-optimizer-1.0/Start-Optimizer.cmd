@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0" || exit /b 1
set "NODE_OPTIONS="
set "NODE_PATH="
set "BIN=node"
if exist "%~dp0..\Atlas-Local\runtime\node-v24.24.0-win-x64\node.exe" set "BIN=%~dp0..\Atlas-Local\runtime\node-v24.24.0-win-x64\node.exe"
if exist "%~dp0..\Atlas-Verify\runtime\node.exe" set "BIN=%~dp0..\Atlas-Verify\runtime\node.exe"
if exist "%~dp0runtime\node.exe" set "BIN=%~dp0runtime\node.exe"
"%BIN%" -e "console.log(process.version); if (Number(process.versions.node.split('.')[0]) < 24) process.exit(1)"
if errorlevel 1 (
 echo Use Node.js 24 or place AtlasOptimizer beside Atlas-Verify.
 pause
 exit /b 1
)
"%BIN%" "server.mjs"
if errorlevel 1 pause
endlocal

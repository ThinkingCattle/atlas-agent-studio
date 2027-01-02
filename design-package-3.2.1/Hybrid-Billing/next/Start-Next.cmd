@echo off
setlocal
cd /d "%~dp0.."
chcp 65001 >nul
node -e "if(process.arch!=='x64'||Number(process.versions.node.split('.')[0])<24)process.exit(1)" || (echo Node.js 24 LTS x64 required. & pause & exit /b 1)
echo Open http://127.0.0.1:3420 and select AtlasNext / EnterpriseCare.
if /I "%~1"=="S01" set "ATLAS_FIXTURE=S01"
node next/launch.mjs
pause

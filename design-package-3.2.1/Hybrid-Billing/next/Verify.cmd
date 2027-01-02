@echo off
setlocal
cd /d "%~dp0.."
chcp 65001 >nul
echo Starting Studio replay on temporary loopback ports...
node --test next/eval/contracts.test.mjs && node next/eval/replay.mjs && node next/eval/judge.mjs && node next/eval/archive.mjs && node next/eval/migrate.mjs && node next/eval/report.mjs && node next/eval/coverage.mjs
pause

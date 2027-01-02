#requires -Version 5.1
<#
.SYNOPSIS
  Restart the agent-eval application processes (API, mocks, workers, cron, frontend).

.DESCRIPTION
  Keeps PostgreSQL and Redis running (fast path: stop-all -ServiceOnly, then start-all).
  DANGER: never run while a batch evaluation is in progress; in-flight cases would be
  interrupted. For a full stop including PG/Redis use stop-all.ps1 (no switch), then
  start-all.ps1.
#>
[CmdletBinding()]
param(
    [switch]$SkipFrontend,
    [switch]$Force
)

$ErrorActionPreference = "Stop"
$Runtime = "D:\GitSpace\Atlas\runtime\agent-eval"

Write-Host "WARNING: restarting app processes interrupts any RUNNING task. Check status.ps1 first."
if ($Force) {
    & (Join-Path $Runtime "stop-all.ps1") -ServiceOnly -Force
} else {
    & (Join-Path $Runtime "stop-all.ps1") -ServiceOnly
    if ($LASTEXITCODE -eq 2) { Write-Host "restart refused: RUNNING/PENDING tasks exist (use -Force only if you are sure)."; exit 2 }
}
Start-Sleep -Seconds 2
if ($SkipFrontend) {
    & (Join-Path $Runtime "start-all.ps1") -SkipFrontend
} else {
    & (Join-Path $Runtime "start-all.ps1")
}

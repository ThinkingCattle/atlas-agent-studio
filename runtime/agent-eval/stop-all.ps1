#requires -Version 5.1
<#
.SYNOPSIS
  Stop the agent-eval local stack (frontend, mocks, API, cron, workers, Redis, PostgreSQL).

.DESCRIPTION
  DANGER: do not run this while a batch evaluation is in progress. It stops the worker
  processes and the database. Use status.ps1 first and make sure no task is RUNNING.

  Safety guard: if project 7 has RUNNING/PENDING tasks (checked through the API) the
  script refuses to stop and exits with code 2. -Force bypasses the guard.
  Forced termination of clients mid-transaction can make PostgreSQL reinitialize
  (0xC000013A on a ROLLBACK backend); PostgreSQL recovers in a few seconds with data
  intact, but an in-flight batch case would fail. Prefer restarting only when idle.

  stop-all.ps1 -ServiceOnly stops only frontend/mocks/API/cron/workers and keeps
  PostgreSQL + Redis running (useful to restart app processes after a code change).

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File runtime\agent-eval\stop-all.ps1 -ServiceOnly
  powershell -NoProfile -ExecutionPolicy Bypass -File runtime\agent-eval\stop-all.ps1
  powershell -NoProfile -ExecutionPolicy Bypass -File runtime\agent-eval\stop-all.ps1 -Force
#>
[CmdletBinding()]
param(
    [switch]$ServiceOnly,
    [switch]$Force
)

$ErrorActionPreference = "Continue"
$Root = "D:\GitSpace\Atlas"
$Runtime = Join-Path $Root "runtime\agent-eval"
$RunDir = Join-Path $Runtime "run"
$PgBin = Join-Path $Root "runtime\db\postgresql\pgsql\bin"
$PgData = Join-Path $Root "runtime\db\pgdata"
$RedisDir = Join-Path $Root "runtime\db\redis"

function Test-Port([int]$Port) {
    try {
        $client = New-Object System.Net.Sockets.TcpClient
        $task = $client.ConnectAsync("127.0.0.1", $Port)
        $ok = $task.Wait(800)
        $connected = $client.Connected
        $client.Close()
        return [bool]($ok -and $connected)
    } catch {
        return $false
    }
}

function Get-ListenPids([int]$Port) {
    $pids = @()
    foreach ($line in (netstat -ano 2>$null)) {
        if ($line -match "^\s*TCP\s+\S+:$Port\s+\S+\s+LISTENING\s+(\d+)\s*$") { $pids += [int]$Matches[1] }
    }
    return @($pids | Select-Object -Unique)
}

function Stop-Port([int]$Port, [string]$Label) {
    foreach ($procId in (Get-ListenPids $Port)) {
        try {
            Stop-Process -Id $procId -Force -ErrorAction Stop
            Write-Host "[stop ] $Label :$Port pid=$procId"
        } catch {
            Write-Warning "stop $Label :$Port pid=$procId failed: $($_.Exception.Message)"
        }
    }
}

function Stop-PidFile([string]$Name) {
    $pidFile = Join-Path $RunDir "$Name.pid"
    if (-not (Test-Path $pidFile)) { return }
    $raw = Get-Content $pidFile -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not ($raw -and $raw.Trim() -match '^\d+$')) { return }
    $procId = [int]$raw.Trim()
    $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
    if ($proc) {
        try {
            Stop-Process -Id $procId -Force -ErrorAction Stop
            Write-Host "[stop ] $Name pid=$procId"
        } catch {
            Write-Warning "stop $Name pid=$procId failed: $($_.Exception.Message)"
        }
    }
}

# Safety guard: refuse to stop while tasks are RUNNING/PENDING unless -Force is given.
# (Forced termination of clients mid-transaction can make PostgreSQL reinitialize; it
# recovers in a few seconds with data intact, but a running batch would lose progress.)
if (-not $Force) {
    $tokenPath = Join-Path $Runtime "admin.token"
    $apiReachable = $false
    try {
        $probe = Invoke-WebRequest -Uri "http://127.0.0.1:8000/health" -UseBasicParsing -TimeoutSec 4
        if ($probe.StatusCode -eq 200) { $apiReachable = $true }
    } catch { $apiReachable = $false }
    if ($apiReachable -and (Test-Path $tokenPath)) {
        try {
            $tok = (Get-Content $tokenPath -Raw).Trim()
            $hdrs = @{ Authorization = "Bearer $tok"; "X-Project-Id" = "7" }
            $running = Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/v1/tasks?page=1&page_size=20&status=RUNNING" -Headers $hdrs -TimeoutSec 8
            $pending = Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/v1/tasks?page=1&page_size=20&status=PENDING" -Headers $hdrs -TimeoutSec 8
            $active = @($running.items).Count + @($pending.items).Count
            if ($active -gt 0) {
                Write-Host "[refuse] $active RUNNING/PENDING task(s) exist in project 7; stopping would interrupt them. Re-run with -Force only if you are sure."
                exit 2
            }
        } catch {
            Write-Warning "could not verify RUNNING tasks ($($_.Exception.Message)); refusing without -Force"
            exit 2
        }
    }
}

# Application processes first (stop new work quickly, then workers).
Stop-Port 5173 "frontend"
Stop-PidFile "frontend"
Stop-Port 8001 "mock-llm"
Stop-PidFile "mock-llm"
Stop-Port 8002 "mock-target"
Stop-PidFile "mock-target"
Stop-Port 8003 "mock-capability"
Stop-PidFile "mock-capability"
Stop-Port 8000 "api"
Stop-PidFile "api"
Stop-PidFile "cron"
Stop-PidFile "worker-qa"
Stop-PidFile "worker-dev"
# Fall back to command-line matching for worker/cron in case pid files were lost.
Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -match "agent_eval\.(worker_main|cron_main)" } |
    ForEach-Object {
        try {
            Stop-Process -Id $_.ProcessId -Force -ErrorAction Stop
            Write-Host "[stop ] pid=$($_.ProcessId) (worker/cron fallback)"
        } catch { Write-Warning "stop worker pid=$($_.ProcessId) failed" }
    }

if (-not $ServiceOnly) {
    if (Test-Path (Join-Path $RedisDir "redis-cli.exe")) {
        & (Join-Path $RedisDir "redis-cli.exe") -h 127.0.0.1 -p 6379 shutdown nosave 2>$null | Out-Null
        Start-Sleep -Seconds 1
    }
    Stop-Port 6379 "redis"
    if (Test-Path (Join-Path $PgBin "pg_ctl.exe")) {
        & (Join-Path $PgBin "pg_ctl.exe") -D $PgData stop -m fast 2>&1 | Select-Object -Last 2 | ForEach-Object { Write-Host "[stop ] postgres: $_" }
        Start-Sleep -Seconds 2
    }
    if (Test-Port 5432) {
        Stop-Port 5432 "postgres"
        Get-Process postgres -ErrorAction SilentlyContinue | ForEach-Object {
            try { Stop-Process -Id $_.Id -Force -ErrorAction Stop } catch { }
        }
    }
    Write-Host "[stop ] done (PG + Redis stopped). Stale postmaster.pid, if any, is cleaned by start-all.ps1."
} else {
    Write-Host "[stop ] done (service-only; PostgreSQL + Redis left running)."
}

& (Join-Path $Runtime "status.ps1")

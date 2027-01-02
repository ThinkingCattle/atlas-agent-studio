#requires -Version 5.1
<#
.SYNOPSIS
  Read-only status for the agent-eval local stack (ports, PIDs, API health, workers, task counts).
#>
[CmdletBinding()]
param()

$ErrorActionPreference = "Continue"
$Root = "D:\GitSpace\Atlas"
$Runtime = Join-Path $Root "runtime\agent-eval"
$RunDir = Join-Path $Runtime "run"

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

function Get-ListenPid([int]$Port) {
    foreach ($line in (netstat -ano 2>$null)) {
        if ($line -match "^\s*TCP\s+\S+:$Port\s+\S+\s+LISTENING\s+(\d+)\s*$") { return [int]$Matches[1] }
    }
    return $null
}

$ports = @(
    @{ Port = 5432; Name = "postgres 18.6" },
    @{ Port = 6379; Name = "redis 5 native" },
    @{ Port = 8000; Name = "agent-eval api" },
    @{ Port = 8001; Name = "mock llm" },
    @{ Port = 8002; Name = "mock target" },
    @{ Port = 8003; Name = "mock capability" },
    @{ Port = 5173; Name = "frontend vite dev" },
    @{ Port = 3000; Name = "Atlas Studio (teammate)" },
    @{ Port = 8004; Name = "Cypher tool (teammate)" },
    @{ Port = 8005; Name = "ontology adapter (teammate)" },
    @{ Port = 8006; Name = "Cypher agent (teammate)" }
)
foreach ($p in $ports) {
    if (Test-Port $p.Port) {
        $listenPid = Get-ListenPid $p.Port
        $procName = ""
        if ($listenPid) {
            $proc = Get-Process -Id $listenPid -ErrorAction SilentlyContinue
            if ($proc) { $procName = $proc.ProcessName }
        }
        Write-Host ("[up  ] {0,-24} :{1,-5} pid={2,-7} {3}" -f $p.Name, $p.Port, $(if ($listenPid) { $listenPid } else { "?" }), $procName)
    } else {
        Write-Host ("[down] {0,-24} :{1}" -f $p.Name, $p.Port)
    }
}

Write-Host "--- managed processes (runtime/agent-eval/run/*.pid) ---"
foreach ($name in @("postgres", "redis", "api", "mock-llm", "mock-target", "mock-capability", "worker-qa", "worker-dev", "cron", "frontend")) {
    $pidFile = Join-Path $RunDir "$name.pid"
    $raw = if (Test-Path $pidFile) { (Get-Content $pidFile -ErrorAction SilentlyContinue | Select-Object -First 1) } else { $null }
    $alive = $false
    if ($raw -and $raw.Trim() -match '^\d+$') {
        $alive = [bool](Get-Process -Id ([int]$raw.Trim()) -ErrorAction SilentlyContinue)
    }
    Write-Host ("[{0}] {1,-16} pidfile={2,-7} alive={3}" -f $(if ($alive) { "up  " } else { "down" }), $name, $(if ($raw) { $raw.Trim() } else { "-" }), $alive)
}

Write-Host "--- API ---"
try {
    $h = Invoke-RestMethod -Uri "http://127.0.0.1:8000/health/ready" -TimeoutSec 8
    Write-Host "health/ready: $($h | ConvertTo-Json -Compress)"
} catch {
    Write-Host "health/ready: FAILED $($_.Exception.Message)"
}
try {
    $reg = Invoke-RestMethod -Uri "http://127.0.0.1:5173/api/v1/auth/registration-config" -TimeoutSec 8
    Write-Host "frontend proxy: ok mode=$($reg.mode)"
} catch {
    Write-Host "frontend proxy: FAILED $($_.Exception.Message)"
}

$tokenPath = Join-Path $Runtime "admin.token"
if (Test-Path $tokenPath) {
    try {
        $tok = (Get-Content $tokenPath -Raw).Trim()
        $hdrs = @{ Authorization = "Bearer $tok"; "X-Project-Id" = "7" }
        $workers = Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/v1/ops/workers" -Headers $hdrs -TimeoutSec 10
        Write-Host ("workers online={0} draining={1} in_flight={2}" -f $workers.online, $workers.draining, $workers.total_in_flight)
        foreach ($w in $workers.items) {
            Write-Host ("  {0} stage={1} status={2} in_flight={3}" -f $w.worker_id, $w.stage, $w.status, $w.in_flight)
        }
        $running = Invoke-RestMethod -Uri "http://127.0.0.1:8000/api/v1/tasks?page=1&page_size=20&status=RUNNING" -Headers $hdrs -TimeoutSec 10
        Write-Host ("project 7 tasks RUNNING={0} (total visible={1})" -f @($running.items).Count, $running.total)
        foreach ($t in @($running.items | Select-Object -First 6)) {
            Write-Host ("  task #{0} {1} finished {2}/{3} pass={4} fail={5} error={6}" -f $t.id, $t.name, $t.finished_cases, $t.total_cases, $t.pass_count, $t.fail_count, $t.error_count)
        }
    } catch {
        Write-Host "workers/tasks query failed: $($_.Exception.Message)"
    }
}

Write-Host "--- log dirs ---"
Write-Host "stack logs  : $Runtime\logs"
Write-Host "app logs    : $Runtime\logs\backend"
Write-Host "traces      : $Runtime\traces"

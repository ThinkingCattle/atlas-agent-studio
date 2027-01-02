# Starts Atlas Agent Studio (latest main, 57db1ad) on 127.0.0.1:3000 in Windows local sandbox mode (no Docker).
# Usage: powershell -ExecutionPolicy Bypass -File runtime\studio\start.ps1 [-Port 3000] [-Restart]
param(
  [int]$Port = 3000,
  [switch]$Restart
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)   # D:\GitSpace\Atlas
$studio = Join-Path $root 'atlas-agent-studio'
$node = $env:ATLAS_NODE
if (-not $node) {
  $node = 'C:\Users\WIN\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'
}
if (-not (Test-Path $node)) { $node = (Get-Command node -ErrorAction Stop).Source }
$logDir = Join-Path $PSScriptRoot 'logs'
$sessions = Join-Path $PSScriptRoot 'sessions'
New-Item -ItemType Directory -Force -Path $logDir, $sessions | Out-Null
$pidFile = Join-Path $PSScriptRoot 'studio.pid'

if ($Restart -and (Test-Path $pidFile)) {
  $old = Get-Content $pidFile -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($old -and (Get-Process -Id $old -ErrorAction SilentlyContinue)) {
    Stop-Process -Id $old -Force
    Start-Sleep -Milliseconds 800
  }
}

# Runtime environment: local sandbox (Windows default, set explicitly), isolated session dirs under runtime/studio/sessions.
$env:ATLAS_SANDBOX_LOCAL = '1'
$env:ATLAS_SESSION_ROOT = $sessions
$env:HOST = '127.0.0.1'
$env:PORT = "$Port"
$env:ATLAS_OPENCODE_BIN = Join-Path $studio 'sandbox\node_modules\opencode-windows-x64\bin\opencode.exe'
# ATLAS_DATA defaults to <studio>/.data -> tracked for this task; ATLAS_TOKEN stays unset (loopback only).

$out = Join-Path $logDir 'studio.out.log'
$err = Join-Path $logDir 'studio.err.log'
$p = Start-Process -FilePath $node -ArgumentList @('src/server.js') -WorkingDirectory $studio `
  -RedirectStandardOutput $out -RedirectStandardError $err -PassThru -WindowStyle Hidden
Set-Content -Path $pidFile -Value $p.Id -Encoding ascii
$ok = $false
for ($i = 0; $i -lt 40; $i++) {
  Start-Sleep -Milliseconds 500
  try {
    $r = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/api/state" -Headers @{ 'X-Atlas' = '1' } -TimeoutSec 2 -UseBasicParsing
    if ($r.StatusCode -eq 200) { $ok = $true; break }
  } catch { }
  if ($p.HasExited) { break }
}
if (-not $ok) {
  Write-Host "START FAILED pid=$($p.Id) exited=$($p.HasExited)"
  if (Test-Path $err) { Get-Content $err -Tail 30 }
  exit 1
}
Write-Host "Atlas Agent Studio started: http://127.0.0.1:$Port  pid=$($p.Id)  logs=$logDir"

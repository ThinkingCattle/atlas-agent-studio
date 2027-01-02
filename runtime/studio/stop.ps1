# Stops the Atlas Agent Studio process recorded in runtime/studio/studio.pid (and its local sandbox children).
$ErrorActionPreference = 'Stop'
$pidFile = Join-Path $PSScriptRoot 'studio.pid'
if (-not (Test-Path $pidFile)) { Write-Host 'no pid file'; exit 0 }
$studioPid = Get-Content $pidFile | Select-Object -First 1
if ($studioPid -and (Get-Process -Id $studioPid -ErrorAction SilentlyContinue)) {
  # Stop worker / opencode children first so nothing is orphaned.
  Get-CimInstance Win32_Process -Filter "ParentProcessId=$studioPid" -ErrorAction SilentlyContinue | ForEach-Object {
    Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue
  }
  Stop-Process -Id $studioPid -Force -ErrorAction SilentlyContinue
  Write-Host "stopped studio pid=$studioPid"
} else {
  Write-Host "studio pid=$studioPid not running"
}
Remove-Item $pidFile -ErrorAction SilentlyContinue

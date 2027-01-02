# runtime/query/run-smoke.ps1 — 依次运行 smoke-cypher / smoke-sql / smoke-agent，并把控制台输出追加到 logs/smoke-*.out.log。
param([switch]$SkipAgent)
. (Join-Path $PSScriptRoot '_common.ps1')
$node = Get-QueryNode
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$log = Join-Path $global:QueryLogDir "smoke-$stamp.out.log"
$scripts = @('smoke-cypher.mjs', 'smoke-sql.mjs')
if (-not $SkipAgent) { $scripts += 'smoke-agent.mjs' }
$failed = $false
foreach ($script in $scripts) {
  Write-Host "`n===== $script ====="
  & $node (Join-Path $PSScriptRoot $script) 2>&1 | Tee-Object -FilePath $log -Append
  if ($LASTEXITCODE -ne 0) { $failed = $true; Write-Host "[run-smoke] $script 失败（exit=$LASTEXITCODE）" }
}
Write-Host "`n[run-smoke] 控制台日志: $log"
if ($failed) { exit 1 }

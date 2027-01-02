# runtime/query/serve-all.ps1 — 在前台保持 8004/8005/8006/8007 存活，并在任一服务退出时自动重启。
# 用法（推荐在 DSH 中用 run_in_background 或独立终端运行）：
#   powershell -NoProfile -ExecutionPolicy Bypass -File runtime\query\serve-all.ps1
# 说明：DSH 每次命令结束后会清理该命令的子进程，因此需要由长驻命令/终端托管这些服务。
. (Join-Path $PSScriptRoot '_common.ps1')
$services = @(
  @{ name = 'telecom-cypher'; script = 'start-cypher.ps1' },
  @{ name = 'sql-simulator'; script = 'start-sql.ps1' },
  @{ name = 'ontology-eval-adapter'; script = 'start-ontology.ps1' },
  @{ name = 'cypher-agent'; script = 'start-agent.ps1' }
)
$ErrorActionPreference = 'Continue'
foreach ($svc in $services) {
  try {
    & (Join-Path $PSScriptRoot $svc.script) | Out-Null
  } catch {
    Write-Host "[serve-all] 启动 $($svc.name) 失败: $($_.Exception.Message)"
  }
}
Write-Host "[serve-all] supervision started at $(Get-Date -Format o); pid=$PID"
while ($true) {
  Start-Sleep -Seconds 5
  foreach ($svc in $services) {
    if (-not (Test-QueryProcess $svc.name)) {
      Write-Host "[serve-all] $(Get-Date -Format o) 检测到 $($svc.name) 未运行，尝试重启"
      try {
        & (Join-Path $PSScriptRoot $svc.script) | Out-Null
      } catch {
        Write-Host "[serve-all] 重启 $($svc.name) 失败: $($_.Exception.Message)"
      }
    }
  }
}

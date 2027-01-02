# 查看 8004/8005/8006/8007 的运行状态与健康检查。
. (Join-Path $PSScriptRoot '_common.ps1')
$rows = @(
  Get-QueryStatus 'telecom-cypher' 8004
  Get-QueryStatus 'ontology-eval-adapter' 8005
  Get-QueryStatus 'cypher-agent' 8006
  Get-QueryStatus 'sql-simulator' 8007
)
foreach ($row in $rows) {
  $summary = if ($row.health) { ($row.health | ConvertTo-Json -Compress -Depth 3) } else { '(no health response)' }
  Write-Host ("{0,-22} port={1} pid={2} running={3} {4}" -f $row.name, $row.port, $row.pid, $row.running, $summary)
}

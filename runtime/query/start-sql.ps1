# 启动 8007 只读 SQL 仿真（sql-simulator，Node 24 node:sqlite），加载仓库内真实本体样例。
. (Join-Path $PSScriptRoot '_common.ps1')
$ontology = Join-Path $global:QueryRoot 'atlas-agent-studio\atlas-platform\agent-assets\ontology'
$svc = Join-Path $global:QueryRoot 'atlas-agent-studio\atlas-platform\services\sql-simulator'
$health = Start-QueryService -Name 'sql-simulator' -Port 8007 -WorkDir $svc -Env @{ ONTOLOGY_ROOT = $ontology }
$health | ConvertTo-Json -Depth 5

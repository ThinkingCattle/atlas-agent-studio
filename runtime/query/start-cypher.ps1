# 启动 8004 只读 Cypher 仿真（telecom-cypher-service），加载仓库内真实本体样例。
. (Join-Path $PSScriptRoot '_common.ps1')
$ontology = Join-Path $global:QueryRoot 'atlas-agent-studio\atlas-platform\agent-assets\ontology'
$svc = Join-Path $global:QueryRoot 'atlas-agent-studio\atlas-platform\services\telecom-cypher-service'
$health = Start-QueryService -Name 'telecom-cypher' -Port 8004 -WorkDir $svc -Env @{ ONTOLOGY_ROOT = $ontology }
$health | ConvertTo-Json -Depth 5

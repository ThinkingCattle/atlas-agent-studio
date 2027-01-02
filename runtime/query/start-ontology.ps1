# 启动 8005 本体用例引擎适配器（ontology-eval-adapter），使用仓库内 581 条用例套件与本体 zip。
. (Join-Path $PSScriptRoot '_common.ps1')
$platform = Join-Path $global:QueryRoot 'atlas-agent-studio\atlas-platform'
$svc = Join-Path $platform 'services\ontology-eval-adapter'
$envs = @{
  ONTOLOGY_SUITE_ROOT = Join-Path $platform 'test-suite\ontology-test-suite'
  ONTOLOGY_ZIP        = Join-Path $platform 'agent-assets\source-zips\telecom_billing_ontology_neo4j.zip'
  ZH_PATH             = Join-Path $platform 'optimizer\atlas-optimizer-1.0\source\zh.txt'
}
$health = Start-QueryService -Name 'ontology-eval-adapter' -Port 8005 -WorkDir $svc -Env $envs -TimeoutSec 60
$health | ConvertTo-Json -Depth 5

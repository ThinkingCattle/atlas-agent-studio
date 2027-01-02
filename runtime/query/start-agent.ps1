# 启动 8006 真实 NL→Cypher 代理（cypher-agent-service）：DeepSeek 生成/摘要 + 8004 执行。
# 密钥由服务自身从 DEEPSEEK_API_KEY_FILE（默认 runtime/secrets/deepseek.key）读取，本脚本不读取、不打印密钥。
. (Join-Path $PSScriptRoot '_common.ps1')
$platform = Join-Path $global:QueryRoot 'atlas-agent-studio\atlas-platform'
$svc = Join-Path $platform 'services\cypher-agent-service'
$keyFile = Join-Path $global:QueryRoot 'runtime\secrets\deepseek.key'
if (-not (Test-Path -LiteralPath $keyFile)) {
  throw "缺少 DeepSeek 密钥文件: $keyFile（请放到 runtime/secrets/deepseek.key，或设置 DEEPSEEK_API_KEY 后手工启动）"
}
$envs = @{
  ONTOLOGY_ROOT       = Join-Path $platform 'agent-assets\ontology'
  ZH_PATH             = Join-Path $platform 'optimizer\atlas-optimizer-1.0\source\zh.txt'
  CYPHER_EXEC_URL     = 'http://127.0.0.1:8004/execute'
  DEEPSEEK_MODEL      = 'deepseek-flash'
  DEEPSEEK_BASE_URL   = 'https://api.deepseek.com/v1'
  DEEPSEEK_API_KEY_FILE = $keyFile
}
$health = Start-QueryService -Name 'cypher-agent' -Port 8006 -WorkDir $svc -Env $envs -TimeoutSec 40
$health | ConvertTo-Json -Depth 5

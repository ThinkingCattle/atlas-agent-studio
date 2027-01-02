# 停止 runtime/query 启动的全部服务（只停止 PID 文件记录且命令行含 server.mjs 的进程）。
. (Join-Path $PSScriptRoot '_common.ps1')
foreach ($name in 'cypher-agent', 'ontology-eval-adapter', 'sql-simulator', 'telecom-cypher') {
  Stop-QueryService $name
}

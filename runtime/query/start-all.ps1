# 按依赖顺序启动全部查询与仿真服务：8004 Cypher -> 8007 SQL -> 8005 本体适配器 -> 8006 NL→Cypher 代理。
# 每个服务独立后台运行，PID 写入 runtime/query/run/*.pid，日志写入 runtime/query/logs/*.log。
$ErrorActionPreference = 'Stop'
& (Join-Path $PSScriptRoot 'start-cypher.ps1') | Out-Null
& (Join-Path $PSScriptRoot 'start-sql.ps1') | Out-Null
& (Join-Path $PSScriptRoot 'start-ontology.ps1') | Out-Null
& (Join-Path $PSScriptRoot 'start-agent.ps1') | Out-Null
& (Join-Path $PSScriptRoot 'status.ps1')

# runtime/query/_common.ps1 — 查询与仿真服务（8004/8005/8006/8007）的启动/停止辅助函数。
# 由 start-*.ps1 / stop-all.ps1 / status.ps1 点源（dot-source）使用。
$ErrorActionPreference = 'Stop'

$global:QueryHere = $PSScriptRoot
$global:QueryRoot = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$global:QueryNode = if ($env:DSH_NODE_EXE) { $env:DSH_NODE_EXE } else { 'C:\Users\WIN\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe' }
$global:QueryLogDir = Join-Path $PSScriptRoot 'logs'
$global:QueryRunDir = Join-Path $PSScriptRoot 'run'
New-Item -ItemType Directory -Force -Path $global:QueryLogDir, $global:QueryRunDir | Out-Null

function Get-QueryNode {
  if (-not (Test-Path -LiteralPath $global:QueryNode)) {
    throw "未找到 node: $($global:QueryNode)。请设置 DSH_NODE_EXE 指向 Node 24 可执行文件。"
  }
  return $global:QueryNode
}

function Get-QueryPid([string]$Name) {
  $file = Join-Path $global:QueryRunDir "$Name.pid"
  if (Test-Path -LiteralPath $file) {
    $value = (Get-Content -LiteralPath $file -Raw).Trim()
    if ($value) { return [int]$value }
  }
  return $null
}

function Test-QueryProcess([string]$Name) {
  $procId = Get-QueryPid $Name
  if (-not $procId) { return $false }
  return [bool](Get-Process -Id $procId -ErrorAction SilentlyContinue)
}

function Test-QueryPortInUse([int]$Port) {
  # 用 TCP 连接探测是否已有监听者（比 Get-NetTCPConnection 在受限环境下更可靠）。
  $client = $null
  try {
    $client = New-Object System.Net.Sockets.TcpClient
    $iar = $client.BeginConnect('127.0.0.1', $Port, $null, $null)
    if ($iar.AsyncWaitHandle.WaitOne(400)) {
      $client.EndConnect($iar)
      return $true
    }
    return $false
  } catch {
    return $false
  } finally {
    if ($client) { try { $client.Close() } catch {} }
  }
}

function Wait-QueryHealth {
  param([string]$Name, [int]$Port, [int]$TimeoutSec = 40)
  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  $url = "http://127.0.0.1:$Port/health"
  while ((Get-Date) -lt $deadline) {
    if (-not (Test-QueryProcess $Name)) {
      $err = Join-Path $global:QueryLogDir "$Name.err.log"
      $tail = if (Test-Path -LiteralPath $err) { (Get-Content -LiteralPath $err -Tail 20 -ErrorAction SilentlyContinue) -join "`n" } else { '(no stderr log)' }
      throw "[$Name] 进程提前退出，启动失败。stderr: $tail"
    }
    try {
      $resp = Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 2 -ErrorAction Stop
      if ($resp.StatusCode -eq 200) { return ($resp.Content | ConvertFrom-Json) }
    } catch {}
    Start-Sleep -Milliseconds 400
  }
  throw "[$Name] 等待 $url 健康检查超时（$TimeoutSec 秒）"
}

function Start-QueryService {
  param(
    [string]$Name,
    [int]$Port,
    [string]$WorkDir,
    [string]$Entry = 'server.mjs',
    [hashtable]$Env = @{},
    [int]$TimeoutSec = 40
  )
  $node = Get-QueryNode
  if (Test-QueryProcess $Name) {
    Write-Host "[$Name] 已在运行 pid=$(Get-QueryPid $Name) port=$Port（如需重启请先运行 stop-all.ps1）"
    return (Wait-QueryHealth -Name $Name -Port $Port -TimeoutSec 10)
  }
  if (Test-QueryPortInUse $Port) {
    throw "[$Name] 端口 $Port 已被其他进程占用，拒绝启动。"
  }
  foreach ($key in $Env.Keys) { Set-Item -Path ("Env:" + $key) -Value $Env[$key] }
  $env:PORT = "$Port"
  $env:HOST = '127.0.0.1'
  $out = Join-Path $global:QueryLogDir "$Name.out.log"
  $err = Join-Path $global:QueryLogDir "$Name.err.log"
  $proc = Start-Process -FilePath $node -ArgumentList @($Entry) -WorkingDirectory $WorkDir `
    -RedirectStandardOutput $out -RedirectStandardError $err -WindowStyle Hidden -PassThru
  Set-Content -LiteralPath (Join-Path $global:QueryRunDir "$Name.pid") -Value $proc.Id -Encoding ascii
  Write-Host "[$Name] 启动 pid=$($proc.Id) port=$Port log=$out"
  $health = Wait-QueryHealth -Name $Name -Port $Port -TimeoutSec $TimeoutSec
  Write-Host "[$Name] 健康检查通过: $($health | ConvertTo-Json -Compress -Depth 4)"
  return $health
}

function Stop-QueryService([string]$Name) {
  $procId = Get-QueryPid $Name
  $pidFile = Join-Path $global:QueryRunDir "$Name.pid"
  if (-not $procId) {
    Write-Host "[$Name] 未运行（无 pid 文件）"
    return
  }
  $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
  if ($proc) {
    $info = Get-CimInstance Win32_Process -Filter "ProcessId=$procId" -ErrorAction SilentlyContinue
    $looksLikeOurNode = ($info -and $info.CommandLine -and $info.CommandLine -match 'server\.mjs') -or ($proc.ProcessName -eq 'node')
    if ($looksLikeOurNode) {
      Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
      Write-Host "[$Name] 已停止 pid=$procId"
    } else {
      Write-Host "[$Name] pid=$procId 不是本脚本启动的 server.mjs 进程，未停止（请人工确认）"
    }
  } else {
    Write-Host "[$Name] 进程已退出（pid=$procId）"
  }
  Remove-Item -LiteralPath $pidFile -ErrorAction SilentlyContinue
}

function Get-QueryStatus([string]$Name, [int]$Port) {
  $running = Test-QueryProcess $Name
  $health = $null
  if ($running) {
    try { $health = (Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$Port/health" -TimeoutSec 2 -ErrorAction Stop).Content | ConvertFrom-Json } catch {}
  }
  return [pscustomobject]@{ name = $Name; port = $Port; pid = (Get-QueryPid $Name); running = $running; health = $health }
}

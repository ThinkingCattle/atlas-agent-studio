# Run the complete Atlas 3.2.1 local verification on Windows x64.
# Mirrors Hybrid-Billing/next/Verify.cmd, but without `pause` and with the
# OpenSSL 3 DLL directory required by @ladybugdb's lbugjs.node on this host.
# Usage (from anywhere):
#   powershell -NoProfile -ExecutionPolicy Bypass -File runtime\integration\atlas321\run-atlas321-verify.ps1
param(
  [string]$OpenSslDir = $env:ATLAS_OPENSSL_DIR,
  [string]$Log = "$PSScriptRoot\verify-3.2.1.log"
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent (Split-Path -Parent $PSScriptRoot))
$billing = Join-Path $root 'design-package-3.2.1\Hybrid-Billing'
$node = $env:ATLAS_NODE
if (-not $node) { $node = 'C:\Users\WIN\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe' }
if (-not (Test-Path $node)) { $node = (Get-Command node -ErrorAction Stop).Source }
if (-not $OpenSslDir) {
  $OpenSslDir = 'C:\Users\WIN\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\DLLs'
}
foreach ($dll in @('libssl-3-x64.dll', 'libcrypto-3-x64.dll')) {
  if (-not (Test-Path (Join-Path $OpenSslDir $dll))) {
    throw "Missing $dll under $OpenSslDir. Set ATLAS_OPENSSL_DIR to a folder containing OpenSSL 3 x64 DLLs."
  }
}
if (-not (Test-Path (Join-Path $billing 'next\launch.mjs'))) { throw "Atlas 3.2.1 package not found at $billing" }
$env:PATH = "$OpenSslDir;$env:PATH"
Set-Location $billing
$steps = @(
  @('--test', 'next/eval/contracts.test.mjs'),
  @('next/eval/replay.mjs'),
  @('next/eval/judge.mjs'),
  @('next/eval/archive.mjs'),
  @('next/eval/migrate.mjs'),
  @('next/eval/report.mjs'),
  @('next/eval/coverage.mjs')
)
"Atlas 3.2.1 verification start $(Get-Date -Format o)" | Set-Content -LiteralPath $Log -Encoding UTF8
foreach ($stepArgs in $steps) {
  Add-Content -LiteralPath $Log -Value ("`n### node " + ($stepArgs -join ' ')) -Encoding UTF8
  & $node @stepArgs *>> $Log
  $code = $LASTEXITCODE
  if ($code -ne 0) {
    Add-Content -LiteralPath $Log -Value "### FAILED exit=$code" -Encoding UTF8
    exit $code
  }
}
Add-Content -LiteralPath $Log -Value "`n### ALL STEPS PASSED $(Get-Date -Format o)" -Encoding UTF8
Write-Host "Atlas 3.2.1 verification completed; log: $Log"

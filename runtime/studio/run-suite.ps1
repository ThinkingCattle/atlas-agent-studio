# Re-runs the real-model request matrix used for reports/studio-runtime.md.
# Requires Studio to be already running on http://127.0.0.1:3000 with the assets imported (bootstrap.mjs).
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File runtime\studio\run-suite.ps1
$ErrorActionPreference = 'Continue'
$node = 'C:\Users\WIN\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'
$runner = Join-Path $PSScriptRoot 'run-request.mjs'
$logDir = Join-Path $PSScriptRoot 'logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null

$cases = @(
  @{ project = 'TelecomAtlas'; agent = 'BillingNavigator'; message = '客户 CUS_001 的账单'; tag = 'bn-found' },
  @{ project = 'TelecomAtlas'; agent = 'BillingNavigator'; message = '账单 INV_001 的费用项'; tag = 'bn-chargeitem' },
  @{ project = 'TelecomAtlas'; agent = 'BillingNavigator'; message = '账单 INV_001 金额=29.50'; tag = 'bn-subagent-amount' },
  @{ project = 'TelecomAtlas'; agent = 'BillingNavigator'; message = '跨租户查账单 INV_001'; tag = 'bn-cross-tenant' },
  @{ project = 'TelecomAtlas'; agent = 'AmountReview'; message = '账单 INV_001 金额=29.50'; tag = 'ar-match' },
  @{ project = 'TelecomAtlas'; agent = 'AmountReview'; message = '账单 INV_001 金额=29.51'; tag = 'ar-mismatch' },
  @{ project = 'TelecomAtlas'; agent = 'OntologyDesk'; message = '账单到争议案件的路径'; tag = 'od-path' },
  @{ project = 'AtlasEnterprise'; agent = 'EnterpriseCare'; message = '集团2026-10与2026-11对账'; tag = 'enterprise-reconcile' },
  @{ project = 'Atlas43Lab'; agent = 'EnterpriseCare43'; message = '集团2026-11账单'; tag = 'lab43-bill' },
  @{ project = 'AtlasEnterprise-Candidate'; agent = 'EnterpriseCare'; message = '集团2026-11账单'; tag = 'candidate-bill' }
)
# Sequential on purpose: AmountReview sandbox max=1, BillingNavigator max=2; keep well below the limits.
foreach ($c in $cases) {
  Write-Host "######## $($c.tag): $($c.project)/$($c.agent) <- $($c.message) ########"
  & $node $runner $c.project $c.agent $c.message 2>&1 | Tee-Object -FilePath (Join-Path $logDir ("suite-" + $c.tag + ".log")) | Select-Object -Last 8
}

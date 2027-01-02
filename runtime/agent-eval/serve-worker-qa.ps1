# Keep the agent-eval QA worker alive under a long-running DSH background job.
# Why: in this DSH session, worker-qa started via run_detached.py can lose its
# CREATE_BREAKAWAY_FROM_JOB race and be killed when the launching command ends.
# This supervisor stays alive as a root background job and restarts the worker if
# it exits. Outside DSH, start-all.ps1 is usually enough.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File runtime\agent-eval\serve-worker-qa.ps1
$ErrorActionPreference = "Continue"
$Root = "D:\GitSpace\Atlas"
$Runtime = Join-Path $Root "runtime\agent-eval"
$Backend = Join-Path $Root "agent-eval\backend"
$Python = Join-Path $Backend ".venv\Scripts\python.exe"
$Log = Join-Path $Runtime "logs\worker-qa.out.log"
$RunDir = Join-Path $Runtime "run"
$PidFile = Join-Path $RunDir "worker-qa.pid"
New-Item -ItemType Directory -Force -Path $RunDir, (Join-Path $Runtime "logs"), (Join-Path $Runtime "tmp") | Out-Null

$env:PYTHONPATH = Join-Path $Runtime "pyshim"
$env:TMP = Join-Path $Runtime "tmp"
$env:TEMP = Join-Path $Runtime "tmp"
$env:PYTHONIOENCODING = "utf-8"
$env:APP_ROLE = "worker"
$env:WORKER_STAGE_FILTER = "QA"
$env:WORKER_ID = "ae-worker-qa-1"

# status.ps1/start-all.ps1 check this PID before spawning a second QA worker.
Set-Content -Path $PidFile -Value $PID -Encoding ascii
Add-Content -Path $Log -Value "[supervisor] QA worker supervisor started pid=$PID" -Encoding UTF8
while ($true) {
    Push-Location $Backend
    try {
        & $Python -m agent_eval.worker_main 2>&1 | ForEach-Object {
            Add-Content -Path $Log -Value ([string]$_) -Encoding UTF8
        }
    } catch {
        Add-Content -Path $Log -Value ("[supervisor] worker error: " + $_.Exception.Message) -Encoding UTF8
    } finally {
        Pop-Location
    }
    Add-Content -Path $Log -Value ("[supervisor] worker exited at $(Get-Date -Format o); restarting in 3s") -Encoding UTF8
    Start-Sleep -Seconds 3
}

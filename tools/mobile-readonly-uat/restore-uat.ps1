$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$AiPython = Join-Path $RepoRoot "services\ai-service\.venv\Scripts\python.exe"
$PidFile = Join-Path $RepoRoot "reports\evaluation\runs\mobile-readonly-uat-20261129\logs\uat-pids.json"

# Stop Backend & FastAPI first so HikariPool does not keep stale schema/OID caches across DROP SCHEMA
if (Test-Path $PidFile) {
    $pids = Get-Content $PidFile -Raw | ConvertFrom-Json
    if ($pids.backend_pid) { Stop-Process -Id $pids.backend_pid -Force -ErrorAction SilentlyContinue }
    if ($pids.delay_proxy_pid) { Stop-Process -Id $pids.delay_proxy_pid -Force -ErrorAction SilentlyContinue }
    if ($pids.fastapi_pid) { Stop-Process -Id $pids.fastapi_pid -Force -ErrorAction SilentlyContinue }
    Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
}

& $AiPython (Join-Path $PSScriptRoot "uat_env.py") restore
& (Join-Path $PSScriptRoot "start-services.ps1")

param(
    [switch]$RemoveContainer
)

$ErrorActionPreference = "SilentlyContinue"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$PidFile = Join-Path $RepoRoot "reports\evaluation\runs\mobile-readonly-uat-20261129\logs\uat-pids.json"

if (Test-Path $PidFile) {
    $pids = Get-Content $PidFile -Raw | ConvertFrom-Json
    if ($pids.backend_pid) { Stop-Process -Id $pids.backend_pid -Force }
    if ($pids.delay_proxy_pid) { Stop-Process -Id $pids.delay_proxy_pid -Force }
    if ($pids.fastapi_pid) { Stop-Process -Id $pids.fastapi_pid -Force }
    Remove-Item $PidFile -Force
}

if ($RemoveContainer) {
    docker rm -f -v digital-fitness-uat-ro-pg
} else {
    docker stop digital-fitness-uat-ro-pg
}
Write-Host "Isolated UAT services stopped."

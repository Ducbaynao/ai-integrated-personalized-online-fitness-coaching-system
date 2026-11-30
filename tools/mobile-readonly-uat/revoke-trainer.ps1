param(
    [switch]$EndRelationship
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$AiPython = Join-Path $RepoRoot "services\ai-service\.venv\Scripts\python.exe"
$PyArgs = @((Join-Path $PSScriptRoot "uat_env.py"), "revoke-trainer")
if ($EndRelationship) {
    $PyArgs += "--end-relationship"
}
& $AiPython @PyArgs

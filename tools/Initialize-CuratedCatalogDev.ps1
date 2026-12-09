param([switch]$LoadOnly)
$ErrorActionPreference = 'Stop'
$catalogRoot = Split-Path $PSScriptRoot -Parent
$catalogLocal = Join-Path $catalogRoot 'infrastructure/data/curated-catalog'
New-Item -ItemType Directory -Force -Path $catalogLocal | Out-Null
$catalogEnvPath = Join-Path $catalogLocal 'environment.local.json'
if (-not (Test-Path -LiteralPath $catalogEnvPath)) {
    # These per-clone credentials stay in the ignored infrastructure/data directory.
    @{
        CATALOG_DB_PASSWORD = ([Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N'))
        CATALOG_S3_SECRET = ([Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N'))
        JWT_SECRET = ([Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N'))
    } | ConvertTo-Json | Set-Content -LiteralPath $catalogEnvPath -Encoding utf8
}
$catalogEnv = Get-Content -LiteralPath $catalogEnvPath -Raw | ConvertFrom-Json
foreach ($catalogProperty in $catalogEnv.PSObject.Properties) {
    [Environment]::SetEnvironmentVariable($catalogProperty.Name, [string]$catalogProperty.Value, 'Process')
}
$env:DATABASE_URL = 'jdbc:postgresql://127.0.0.1:15496/gymstar_curated'
$env:DATABASE_USERNAME = 'catalog_dev'
$env:DATABASE_PASSWORD = $env:CATALOG_DB_PASSWORD
$env:CHAT_S3_ENDPOINT = 'http://127.0.0.1:19000'
$env:CHAT_S3_PRIVATE_BUCKET = 'gymstar-curated'
$env:CHAT_S3_ACCESS_KEY = 'catalog_dev'
$env:CHAT_S3_SECRET_KEY = $env:CATALOG_S3_SECRET
$env:CHAT_CLAMD_INTERNAL_HOST = '127.0.0.1'
$env:CHAT_CLAMD_INTERNAL_PORT = '13320'
$env:SPRING_PROFILES_ACTIVE = 'dev'
$env:AUTH_JWT_SECRET = $env:JWT_SECRET
$env:SPRING_MAIL_HOST = '127.0.0.1'
$env:SPRING_MAIL_PORT = '11025'
$env:VERIFICATION_EMAIL_MODE = 'mailpit'
$env:BACKEND_PORT = '18090'
$env:SERVER_ADDRESS = '0.0.0.0'
$env:APP_CORS_ALLOWED_ORIGINS = 'http://localhost:18091,http://127.0.0.1:18091,http://localhost:15183,http://127.0.0.1:15183'
$env:AI_SERVICE_ENABLED = 'false'
$env:APP_SCHEDULING_ENABLED = 'false'
$env:AI_KNOWLEDGE_OUTBOX_WORKER_ENABLED = 'false'
$env:AI_ORPHAN_RECOVERY_ENABLED = 'false'
if (-not $LoadOnly) {
    docker compose -p gymstar-curated-catalog -f (Join-Path $catalogRoot 'infrastructure/compose.curated-catalog.yml') up -d
    if ($LASTEXITCODE -ne 0) { throw 'Isolated infrastructure startup failed' }
    python (Join-Path $PSScriptRoot 'prepare_catalog_storage.py')
    if ($LASTEXITCODE -ne 0) { throw 'Storage preparation failed' }
}
Write-Host 'Curated dev environment loaded: API 18090, DB 15496, private storage 19000. No demo database selected.'

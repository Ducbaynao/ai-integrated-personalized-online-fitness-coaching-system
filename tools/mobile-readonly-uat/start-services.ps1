param(
    [switch]$Foreground,
    [switch]$KeepAlive,
    [int]$AgentDelaySeconds = 0,
    [ValidateSet("simulated", "openai")]
    [string]$Provider = "simulated"
)

if ($AgentDelaySeconds -lt 0) {
    throw "AgentDelaySeconds must be >= 0."
}

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$EvidenceLogs = Join-Path $RepoRoot "reports\evaluation\runs\mobile-readonly-uat-20261129\logs"
New-Item -ItemType Directory -Force -Path $EvidenceLogs | Out-Null

$AiPython = Join-Path $RepoRoot "services\ai-service\.venv\Scripts\python.exe"
$BackendJar = Join-Path $RepoRoot "services\backend\target\backend-0.0.1-SNAPSHOT.jar"
$JavaExe = "C:\Program Files\Eclipse Adoptium\jdk-21.0.12.101-hotspot\bin\java.exe"
if (-not (Test-Path $JavaExe)) {
    $JavaExe = "java"
}

if (-not (Test-Path $AiPython)) { throw "Missing AI venv python: $AiPython" }
if (-not (Test-Path $BackendJar)) { throw "Missing Backend jar: $BackendJar" }

$UatOpenAiKey = ""
if ($Provider -eq "openai") {
    $UatEnvPath = Join-Path $RepoRoot "services\ai-service\.env"
    $UatOpenAiKey = & $AiPython -c "import os,sys; from dotenv import dotenv_values; values=dotenv_values(sys.argv[1]); key=os.environ.get('OPENAI_API_KEY') or values.get('OPENAI_API_KEY') or ''; sys.stdout.write(key)" $UatEnvPath
    if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($UatOpenAiKey)) {
        throw "OpenAI key is missing. Configure it locally in services/ai-service/.env; never paste it into chat."
    }
}

# Ensure isolated Postgres is running and seeded
& $AiPython (Join-Path $PSScriptRoot "uat_env.py") setup | Out-Null

$FastApiEnv = @{
    F01_PROVIDER                 = $Provider
    F01_MOCK_ENABLED             = if ($Provider -eq "simulated") { "true" } else { "false" }
    OPENAI_API_KEY               = $UatOpenAiKey
    OPENAI_API_URL               = "https://api.openai.com/v1/chat/completions"
    OPENAI_MODEL                 = "gpt-4o-mini-2024-07-18"
    OPENAI_STORE                 = "false"
    OPENAI_MAX_COMPLETION_TOKENS  = "800"
    OPENAI_MAX_RETRIES           = "1"
    RAG_RERANK_ENABLED           = "false"
    RAG_MMR_ENABLED              = "false"
    BACKEND_BASE_URL             = "http://127.0.0.1:18080"
    INTERNAL_SERVICE_KEY         = "uat-isolated-internal-key-32chars"
}

$AiUpstreamForBackend = "http://127.0.0.1:18000"
if ($AgentDelaySeconds -gt 0) {
    $AiUpstreamForBackend = "http://127.0.0.1:18001"
}

$BackendEnv = @{
    SPRING_PROFILES_ACTIVE                   = "dev"
    SERVER_PORT                              = "18080"
    SERVER_ADDRESS                           = "0.0.0.0"
    DATABASE_URL                             = "jdbc:postgresql://127.0.0.1:15436/uat_readonly"
    DATABASE_USERNAME                        = "fitness_app"
    DATABASE_PASSWORD                        = "uat_isolated_pw"
    JWT_SECRET                               = "uat-isolated-dev-jwt-secret-at-least-32-bytes-long"
    AI_SERVICE_MODE                          = "http"
    AI_SERVICE_BASE_URL                      = $AiUpstreamForBackend
    AI_INTERNAL_SERVICE_KEY                  = "uat-isolated-internal-key-32chars"
    AI_AGENT_ENABLED                         = "true"
    AI_AGENT_PROPOSALS_ENABLED               = "false"
    AI_RETRIEVAL_HYBRID_ENABLED              = "false"
    AI_KNOWLEDGE_OUTBOX_WORKER_ENABLED       = "true"
    AI_EMBEDDING_PROVIDER                    = $Provider
    AI_EMBEDDING_BASE_URL                    = "https://api.openai.com"
    AI_EMBEDDING_MODEL                       = "text-embedding-3-small"
    AI_EMBEDDING_API_KEY                     = $UatOpenAiKey
    OPENAI_API_KEY                           = $UatOpenAiKey
    MANAGEMENT_HEALTH_MAIL_ENABLED           = "false"
    CORS_ALLOWED_ORIGINS                     = "http://localhost:8081,http://127.0.0.1:8081,http://192.168.1.8:8081"
}

$FastApiOut = Join-Path $EvidenceLogs "fastapi-uat.log"
$FastApiErr = Join-Path $EvidenceLogs "fastapi-uat.err.log"
$BackendOut = Join-Path $EvidenceLogs "backend-uat.log"
$BackendErr = Join-Path $EvidenceLogs "backend-uat.err.log"

$DelayProxyOut = Join-Path $EvidenceLogs "delay-proxy-uat.log"
$DelayProxyErr = Join-Path $EvidenceLogs "delay-proxy-uat.err.log"
$dpProc = $null

foreach ($kv in $FastApiEnv.GetEnumerator()) {
    [System.Environment]::SetEnvironmentVariable($kv.Key, $kv.Value, "Process")
}
$faProc = Start-Process -FilePath $AiPython `
    -ArgumentList @("-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "18000") `
    -WorkingDirectory (Join-Path $RepoRoot "services\ai-service") `
    -RedirectStandardOutput $FastApiOut `
    -RedirectStandardError $FastApiErr `
    -PassThru -WindowStyle Hidden

if ($AgentDelaySeconds -gt 0) {
    $dpProc = Start-Process -FilePath $AiPython `
        -ArgumentList @(
            (Join-Path $PSScriptRoot "delay_proxy.py"),
            "--listen-host", "127.0.0.1",
            "--listen-port", "18001",
            "--upstream-url", "http://127.0.0.1:18000",
            "--delay-seconds", "$AgentDelaySeconds",
            "--match-path", "/internal/v1/agent/turns"
        ) `
        -WorkingDirectory $PSScriptRoot `
        -RedirectStandardOutput $DelayProxyOut `
        -RedirectStandardError $DelayProxyErr `
        -PassThru -WindowStyle Hidden
}

foreach ($kv in $BackendEnv.GetEnumerator()) {
    [System.Environment]::SetEnvironmentVariable($kv.Key, $kv.Value, "Process")
}
$beProc = Start-Process -FilePath $JavaExe `
    -ArgumentList @("-jar", $BackendJar) `
    -WorkingDirectory $RepoRoot `
    -RedirectStandardOutput $BackendOut `
    -RedirectStandardError $BackendErr `
    -PassThru -WindowStyle Hidden

$PidFile = Join-Path $EvidenceLogs "uat-pids.json"
@{
    fastapi_pid = $faProc.Id
    delay_proxy_pid = if ($dpProc) { $dpProc.Id } else { $null }
    backend_pid = $beProc.Id
    fastapi_port = 18000
    delay_proxy_port = if ($dpProc) { 18001 } else { $null }
    agent_delay_seconds = $AgentDelaySeconds
    provider = $Provider
    session_cost_cap_usd = $null
    backend_port = 18080
    pg_container = "digital-fitness-uat-ro-pg"
    pg_port = 15436
} | ConvertTo-Json | Set-Content -Path $PidFile -Encoding UTF8

if ($dpProc) {
    Write-Host "Started FastAPI PID=$($faProc.Id) (127.0.0.1:18000), DelayProxy PID=$($dpProc.Id) (127.0.0.1:18001, ${AgentDelaySeconds}s on /internal/v1/agent/turns), and Backend PID=$($beProc.Id) (0.0.0.0:18080)."
} else {
    Write-Host "Started FastAPI PID=$($faProc.Id) (127.0.0.1:18000) and Backend PID=$($beProc.Id) (0.0.0.0:18080)."
}
Write-Host "Waiting for health checks..."

$ready = $false
for ($i = 0; $i -lt 45; $i++) {
    try {
        $fResp = Invoke-WebRequest -Uri "http://127.0.0.1:18000/health" -TimeoutSec 2 -UseBasicParsing
        $bResp = Invoke-WebRequest -Uri "http://127.0.0.1:18080/actuator/health" -TimeoutSec 2 -UseBasicParsing
        if ($fResp.StatusCode -eq 200 -and $bResp.StatusCode -eq 200) {
            $ready = $true
            break
        }
    } catch {}
    Start-Sleep -Seconds 2
}

if (-not $ready) {
    throw "Services did not become healthy within 90s. Check logs in $EvidenceLogs"
}

Write-Host "Isolated UAT services are healthy (proposals=false, provider=$Provider, agent_delay_s=$AgentDelaySeconds)."
if ($Provider -eq "openai") {
    Write-Host "Live OpenAI UAT: real billable chat and embeddings; no session cost cap."
} else {
    Write-Host "Simulated UAT: paid_calls=0."
}

if ($KeepAlive) {
    $waitPids = @($faProc.Id, $beProc.Id)
    if ($dpProc) { $waitPids += $dpProc.Id }
    Wait-Process -Id $waitPids
}

param(
    [ValidateSet("usb", "lan")]
    [string]$Mode = "usb",
    [string]$LanIp = "192.168.1.8"
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$MobileDir = Join-Path $RepoRoot "apps\mobile"

if ($Mode -eq "usb") {
    $Adb = "D:\Android\Sdk\platform-tools\adb.exe"
    if (-not (Test-Path $Adb)) { $Adb = "adb" }
    & $Adb reverse tcp:18080 tcp:18080
    & $Adb reverse tcp:8081 tcp:8081
    $env:EXPO_PUBLIC_API_BASE_URL = "http://127.0.0.1:18080/api/v1"
    Write-Host "ADB reverse active (18080 & 8081). EXPO_PUBLIC_API_BASE_URL=$($env:EXPO_PUBLIC_API_BASE_URL)"
    Push-Location $MobileDir
    try {
        npx expo start --host localhost --port 8081 --clear
    } finally {
        Pop-Location
    }
} else {
    $env:EXPO_PUBLIC_API_BASE_URL = "http://${LanIp}:18080/api/v1"
    Write-Host "LAN mode active. EXPO_PUBLIC_API_BASE_URL=$($env:EXPO_PUBLIC_API_BASE_URL)"
    Push-Location $MobileDir
    try {
        npx expo start --host lan --port 8081 --clear
    } finally {
        Pop-Location
    }
}

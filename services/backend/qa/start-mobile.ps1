param([switch]$Blocks, [switch]$Smoke, [switch]$Wifi, [string]$InterfaceAlias = "Wi-Fi")
$ErrorActionPreference = 'Stop'
$arguments = @('-X','utf8',(Join-Path $PSScriptRoot 'mobile_qa.py'))
if ($Blocks) {
  if (!$Wifi) { throw 'Use -Wifi for the isolated blocks launcher' }
  $arguments += '--blocks'
}
if ($Wifi) {
  $addresses = @(Get-NetIPAddress -InterfaceAlias $InterfaceAlias -AddressFamily IPv4 |
    Where-Object { $_.AddressState -eq 'Preferred' -and $_.IPAddress -notlike '169.254.*' })
  if ($addresses.Count -ne 1) { throw 'Select one Wi-Fi adapter with -InterfaceAlias.' }
  $arguments += @('--wifi', "$($addresses[0].IPAddress)/$($addresses[0].PrefixLength)")
} elseif (!$Smoke) {
  $serial = & adb -d get-serialno
  if ($LASTEXITCODE -ne 0 -or !$serial) { throw 'Connect and authorize Android USB first.' }
}
if ($Smoke) { $arguments += '--smoke' }
& python @arguments
if ($LASTEXITCODE -ne 0) { throw 'Mobile QA stopped. Check the last QA run.' }

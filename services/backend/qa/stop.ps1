param([Parameter(Mandatory=$true)][string]$Run)
if ($Run -notmatch '^ia-run-[a-f0-9]{10}$') { throw 'Invalid QA run' }
$root = Join-Path $PSScriptRoot "..\target\$Run"
if (-not (Test-Path -LiteralPath (Join-Path $root 'serving'))) { throw 'No interactive QA owner' }
New-Item -Path (Join-Path $root 'stop.request') -ItemType File -ErrorAction Stop | Out-Null

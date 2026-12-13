param([switch]$Smoke, [string]$Jar = "chat-qa-12567178ef6d.jar")
$ErrorActionPreference = 'Stop'
if ($Jar -notmatch '^chat-qa-[a-f0-9]{12}\.jar$') { throw 'Invalid QA artifact' }
$artifact=Join-Path $PSScriptRoot "..\target\$Jar"
$arguments=@('-B','-X','utf8',(Join-Path $PSScriptRoot 'runtime.py'),$artifact)
if (-not $Smoke) { $arguments += '--serve' }
$OutputEncoding = [System.Text.UTF8Encoding]::new($false)
if ($MyInvocation.ExpectingInput) {
    $input | python @arguments
} else {
    python @arguments
}
exit $LASTEXITCODE

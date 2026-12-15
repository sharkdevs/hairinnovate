$ErrorActionPreference = 'Stop'
$oldHost = $env:PGHOST
try {
    $env:PGHOST = 'must-not-be-contacted.invalid'
    $output = & "$PSScriptRoot\drill.ps1" -PostgresBin $args[0]
    if ($env:PGHOST -ne 'must-not-be-contacted.invalid') {
        throw 'Drill did not restore the caller PostgreSQL environment'
    }
} finally {
    $env:PGHOST = $oldHost
}
if ($LASTEXITCODE -ne 0) { throw "Recovery drill exited with $LASTEXITCODE" }
$text = $output -join "`n"
foreach ($expected in @(
    'PASS: backup role is read-only',
    'PASS: restored records and constraints',
    'PASS: truncated archive rejected',
    'PASS: isolated recovery drill completed'
)) {
    if (-not $text.Contains($expected)) { throw "Missing result: $expected" }
}
$output

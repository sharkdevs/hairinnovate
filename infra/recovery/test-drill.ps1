[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [string] $PostgresBin,
    [ValidateNotNullOrEmpty()]
    [string] $Migrations
)

$ErrorActionPreference = 'Stop'
$oldHost = $env:PGHOST
try {
    $env:PGHOST = 'must-not-be-contacted.invalid'
    $output = & "$PSScriptRoot\drill.ps1" @PSBoundParameters
    if ($env:PGHOST -ne 'must-not-be-contacted.invalid') {
        throw 'Drill did not restore the caller PostgreSQL environment'
    }
} finally {
    $env:PGHOST = $oldHost
}
if ($LASTEXITCODE -ne 0) { throw "Recovery drill exited with $LASTEXITCODE" }
$expected = @(
    'PASS: backup role is read-only',
    'PASS: restored records and constraints',
    'PASS: truncated archive rejected',
    'PASS: isolated recovery drill completed'
)
if ($Migrations) {
    $expected += 'PASS: restored POS tender and stock ledger reconcile'
    $expected += 'PASS: restored ledger rejects updates and deletes'
    if (Test-Path -LiteralPath (Join-Path $Migrations '202612150007_stock_threshold')) {
        $expected += 'PASS: restored reorder threshold flags low stock within bounds'
    }
    if (Test-Path -LiteralPath (Join-Path $Migrations '202612150008_campaign_context')) {
        $expected += 'PASS: restored sanitized campaign landing context'
    }
    if (Test-Path -LiteralPath (Join-Path $Migrations '202612150009_posted_facts')) {
        $expected += 'PASS: invalid existing order blocked 009 without partial changes'
        $expected += 'PASS: populated upgrade preserved posted facts and money bounds after restore'
    }
}
foreach ($line in $expected) {
    if ($output -notcontains $line) { throw "Missing result: $line" }
}
$output

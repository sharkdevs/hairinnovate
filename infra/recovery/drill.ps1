[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [string] $PostgresBin,
    [ValidateNotNullOrEmpty()]
    [string] $Migrations
)

$ErrorActionPreference = 'Stop'
$bin = (Resolve-Path -LiteralPath $PostgresBin).Path
foreach ($name in @('initdb', 'pg_ctl', 'createdb', 'psql', 'pg_dump', 'pg_restore')) {
    if (-not (Test-Path -LiteralPath (Join-Path $bin "$name.exe") -PathType Leaf)) {
        throw "Missing PostgreSQL executable: $name.exe"
    }
}

if ($Migrations) {
    $steps = @(Get-ChildItem -LiteralPath $Migrations -Directory -Force | Sort-Object Name)
    if (-not $steps) { throw 'No Prisma migration directories found' }
    foreach ($step in $steps) {
        if (-not (Test-Path -LiteralPath (Join-Path $step.FullName 'migration.sql') -PathType Leaf)) {
            throw "Missing migration.sql in $($step.Name)"
        }
    }
}

function Invoke-Pg {
    param([string] $Name, [string[]] $Arguments, [string] $InputSql)
    if ($InputSql) {
        $InputSql | & (Join-Path $bin "$Name.exe") @Arguments | Out-Null
    } else {
        & (Join-Path $bin "$Name.exe") @Arguments | Out-Null
    }
    if ($LASTEXITCODE -ne 0) { throw "$Name failed with exit code $LASTEXITCODE" }
}

$previousPg = @{}
Get-ChildItem Env: | Where-Object Name -Like 'PG*' | ForEach-Object {
    $previousPg[$_.Name] = $_.Value
    Remove-Item -LiteralPath "Env:$($_.Name)"
}
$root = Join-Path ([System.IO.Path]::GetTempPath()) ("hairinnovate-recovery-" + [guid]::NewGuid().ToString('N'))
$data = Join-Path $root 'cluster'
$started = $false
$startAttempted = $false
$rootCreated = $false
$canRemove = $true
try {
    New-Item -ItemType Directory -Path $root | Out-Null
    $rootCreated = $true
    $identity = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
    $acl = [System.Security.AccessControl.DirectorySecurity]::new()
    $acl.SetOwner($identity)
    $acl.SetAccessRuleProtection($true, $false)
    $rule = [System.Security.AccessControl.FileSystemAccessRule]::new(
        $identity, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
    $acl.AddAccessRule($rule)
    Set-Acl -LiteralPath $root -AclObject $acl
    function New-DrillPassword {
        $bytes = [byte[]]::new(32)
        [System.Security.Cryptography.RandomNumberGenerator]::Fill($bytes)
        [Convert]::ToHexString($bytes)
    }
    $adminPassword = New-DrillPassword
    $sourcePassword = New-DrillPassword
    $backupPassword = New-DrillPassword
    $restorePassword = New-DrillPassword
    $pwfile = Join-Path $root 'init-password'
    $passfile = Join-Path $root 'pgpass.conf'
    [System.IO.File]::WriteAllText($pwfile, "$adminPassword`n")

    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
    $listener.Start()
    $port = $listener.LocalEndpoint.Port
    $listener.Stop()
    $credentials = @(
        "127.0.0.1:${port}:*:drill_admin:$adminPassword"
        "127.0.0.1:${port}:*:drill_source:$sourcePassword"
        "127.0.0.1:${port}:*:drill_backup:$backupPassword"
        "127.0.0.1:${port}:*:drill_restore:$restorePassword"
    )
    [System.IO.File]::WriteAllText($passfile, (($credentials -join "`n") + "`n"))

    Invoke-Pg 'initdb' @('-D', $data, '-U', 'drill_admin', '--auth', 'scram-sha-256', '--pwfile', $pwfile,
        '--encoding', 'UTF8', '--locale', 'C', '--no-instructions')
    $serverLog = Join-Path $root 'server.log'
    $startArgs = @('-D', "`"$data`"", '-l', "`"$serverLog`"", '-o', "`"-h 127.0.0.1 -p $port`"", '-w', '-t', '180', 'start')
    $startAttempted = $true
    $start = Start-Process -FilePath (Join-Path $bin 'pg_ctl.exe') -ArgumentList $startArgs `
        -RedirectStandardOutput (Join-Path $root 'startup.out') `
        -RedirectStandardError (Join-Path $root 'startup.err') -PassThru
    $start.WaitForExit()
    if ($start.ExitCode -ne 0) {
        throw "PostgreSQL startup failed: $(Get-Content -LiteralPath (Join-Path $root 'startup.err') -Raw)"
    }
    $started = $true
    $env:PGHOST = '127.0.0.1'
    $env:PGPORT = "$port"
    $env:PGPASSFILE = $passfile
    $env:PGSSLMODE = 'disable'
    $env:PGCONNECT_TIMEOUT = '30'
    $env:PGUSER = 'drill_admin'
    $env:PGDATABASE = 'postgres'

    $setup = @"
CREATE ROLE drill_source LOGIN PASSWORD '$sourcePassword';
CREATE ROLE drill_backup LOGIN PASSWORD '$backupPassword';
CREATE ROLE drill_restore LOGIN PASSWORD '$restorePassword';
"@
    Invoke-Pg 'psql' @('-X', '-v', 'ON_ERROR_STOP=1', '-q') $setup
    Invoke-Pg 'createdb' @('-O', 'drill_source', 'drill_source')
    Invoke-Pg 'createdb' @('-O', 'drill_restore', 'drill_restored')
    Invoke-Pg 'createdb' @('-O', 'drill_restore', 'drill_corrupt')

    $env:PGUSER = 'drill_source'
    $env:PGDATABASE = 'drill_source'
    $psql = @('-X', '-v', 'ON_ERROR_STOP=1', '-q')
    if ($Migrations) {
        function Invoke-Migration([System.IO.DirectoryInfo] $Step) {
            $file = (Join-Path $Step.FullName 'migration.sql').Replace('\', '/')
            if ($file.Contains("'")) { throw "Unsupported migration path: $($Step.Name)" }
            # psql parses only this fixed wrapper. \gexec sends the file to the server verbatim, so
            # migration text (including regex backslashes) can never run psql client commands.
            @"
\lo_import '$file'
\set migration_lo :LASTOID
SELECT ltrim(convert_from(lo_get(:migration_lo), 'UTF8'), chr(65279)) \gexec
\lo_unlink :migration_lo
"@ | & (Join-Path $bin 'psql.exe') @psql -v VERBOSITY=verbose --single-transaction -f - 2>&1
        }
        $catalogSql = @'
SELECT md5(string_agg(item, ',' ORDER BY item)) || ' refunded=' ||
       (SELECT refunded FROM "Order" WHERE "orderNumber" = 'DRILL-ORDER')
FROM (
    SELECT 'a:' || a.attrelid::regclass || '.' || a.attname FROM pg_attribute a
    JOIN pg_class r ON r.oid = a.attrelid
    WHERE r.relnamespace = 'public'::regnamespace AND a.attnum > 0 AND NOT a.attisdropped
    UNION ALL
    SELECT 'c:' || conrelid::regclass || '.' || conname FROM pg_constraint
    WHERE connamespace = 'public'::regnamespace
    UNION ALL
    SELECT 't:' || t.tgrelid::regclass || '.' || t.tgname FROM pg_trigger t
    JOIN pg_class r ON r.oid = t.tgrelid WHERE r.relnamespace = 'public'::regnamespace
    UNION ALL
    SELECT 'f:' || oid::regprocedure FROM pg_proc WHERE pronamespace = 'public'::regnamespace
) catalogue(item);
'@
        function Get-CatalogState {
            $state = $catalogSql | & (Join-Path $bin 'psql.exe') @psql -At -f -
            if ($LASTEXITCODE -ne 0) { throw 'Could not read the catalogue state' }
            "$state"
        }
        $names = @($steps.Name)
        $threshold = $names -contains '202612150007_stock_threshold'
        $campaign = $names -contains '202612150008_campaign_context'
        $contextArgs = @('-v', "threshold=$(if ($threshold) { 'on' } else { 'off' })",
            '-v', "campaign=$(if ($campaign) { 'on' } else { 'off' })")
        function Add-Fixtures([switch] $Service) {
            Invoke-Pg 'psql' ($psql + @('-f', "$PSScriptRoot\seed-commerce.sql"))
            if ($Service) { Invoke-Pg 'psql' ($psql + @('-f', "$PSScriptRoot\seed-service.sql")) }
            if ($threshold -or $campaign) {
                Invoke-Pg 'psql' ($psql + $contextArgs + @('-f', "$PSScriptRoot\seed-context.sql"))
            }
        }

        $postedFacts = $false
        foreach ($step in $steps) {
            $sql = Get-Content -LiteralPath (Join-Path $step.FullName 'migration.sql') -Raw -Encoding utf8
            if ([string]::IsNullOrWhiteSpace($sql)) { throw "Expected nonempty migration SQL in $($step.Name)" }
            if ($step.Name -eq '202612150009_posted_facts') {
                Add-Fixtures -Service
                # Commit invalid data in a disposable copy. The real migration must fail without
                # leaving any of its objects behind and without silently repairing the row.
                $env:PGUSER = 'drill_admin'
                $env:PGDATABASE = 'postgres'
                Invoke-Pg 'createdb' @('-O', 'drill_source', '-T', 'drill_source', 'drill_dirty')
                $env:PGUSER = 'drill_source'
                $env:PGDATABASE = 'drill_dirty'
                Invoke-Pg 'psql' $psql 'UPDATE "Order" SET refunded = -1 WHERE "orderNumber" = ''DRILL-ORDER'';'
                $before = Get-CatalogState
                $failure = Invoke-Migration $step
                if ($LASTEXITCODE -ne 3 -or ($failure -join "`n") -notmatch '23514:.*order_amounts') {
                    throw "Expected invalid existing order to block migration 009: $failure"
                }
                $after = Get-CatalogState
                if ($after -ne $before -or $after -notmatch ' refunded=-1\.00$') {
                    throw "Failed migration changed the catalogue or data: $before -> $after"
                }
                $env:PGUSER = 'drill_admin'
                $env:PGDATABASE = 'postgres'
                Invoke-Pg 'psql' $psql 'DROP DATABASE drill_dirty WITH (FORCE);'
                $env:PGUSER = 'drill_source'
                $env:PGDATABASE = 'drill_source'
                Write-Output 'PASS: invalid existing order blocked 009 without partial changes'
                $postedFacts = $true
            }
            $result = Invoke-Migration $step
            if ($LASTEXITCODE -ne 0) { throw "Migration $($step.Name) failed: $result" }
            Write-Output "Applied migration: $($step.Name)"
        }
        if (-not $postedFacts) { Add-Fixtures }
        $writeProbe = 'UPDATE "InventoryBalance" SET "onHand" = "onHand" + 1;'
    } else {
        $seed = @'
CREATE TABLE inventory (
    id integer PRIMARY KEY,
    sku text NOT NULL UNIQUE,
    quantity integer NOT NULL CHECK (quantity >= 0)
);
CREATE TABLE movements (
    id integer PRIMARY KEY,
    inventory_id integer NOT NULL REFERENCES inventory(id),
    delta integer NOT NULL CHECK (delta <> 0)
);
INSERT INTO inventory VALUES (1, 'SYNTHETIC-A', 7), (2, 'SYNTHETIC-B', 3);
INSERT INTO movements VALUES (1, 1, 7), (2, 2, 3);
'@
        Invoke-Pg 'psql' $psql $seed
        $writeProbe = "INSERT INTO inventory VALUES (3, 'UNAUTHORISED', 1);"
    }
    Invoke-Pg 'psql' $psql @'
GRANT USAGE ON SCHEMA public TO drill_backup;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO drill_backup;
GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO drill_backup;
'@

    $env:PGUSER = 'drill_backup'
    $denial = $writeProbe | & (Join-Path $bin 'psql.exe') @psql -v VERBOSITY=verbose 2>&1
    if ($LASTEXITCODE -ne 3 -or ($denial -join "`n") -notmatch '\b42501\b') {
        throw 'Backup role write-denial check failed'
    }
    Write-Output 'PASS: backup role is read-only'
    $archive = Join-Path $root 'synthetic.dump'
    Invoke-Pg 'pg_dump' @('-Fc', '--no-owner', '--no-acl', '-f', $archive)

    $env:PGUSER = 'drill_restore'
    $env:PGDATABASE = 'drill_restored'
    Invoke-Pg 'pg_restore' @('--exit-on-error', '--no-owner', '--no-acl', '-d', 'drill_restored', $archive)
    if ($Migrations) {
        Invoke-Pg 'psql' ($psql + @('-f', "$PSScriptRoot\verify-commerce.sql"))
        if ($postedFacts) {
            Invoke-Pg 'psql' ($psql + @('-f', "$PSScriptRoot\verify-posted-facts.sql"))
            Write-Output 'PASS: populated upgrade preserved posted facts and money bounds after restore'
        }
        if ($threshold -or $campaign) {
            Invoke-Pg 'psql' ($psql + $contextArgs + @('-f', "$PSScriptRoot\verify-context.sql"))
            if ($threshold) { Write-Output 'PASS: restored reorder threshold flags low stock within bounds' }
            if ($campaign) { Write-Output 'PASS: restored sanitized campaign landing context' }
        }
        Write-Output 'PASS: restored POS tender and stock ledger reconcile'
        Write-Output 'PASS: restored ledger rejects updates and deletes'
    } else {
        $verify = @'
DO $$
BEGIN
    IF (SELECT count(*) FROM inventory) <> 2 OR
       (SELECT sum(quantity) FROM inventory) <> 10 OR
       (SELECT count(*) FROM movements) <> 2 OR
       NOT EXISTS (SELECT 1 FROM inventory WHERE id = 1 AND sku = 'SYNTHETIC-A' AND quantity = 7) OR
       NOT EXISTS (SELECT 1 FROM inventory WHERE id = 2 AND sku = 'SYNTHETIC-B' AND quantity = 3) OR
       NOT EXISTS (SELECT 1 FROM movements WHERE id = 1 AND inventory_id = 1 AND delta = 7) OR
       NOT EXISTS (SELECT 1 FROM movements WHERE id = 2 AND inventory_id = 2 AND delta = 3) THEN
        RAISE EXCEPTION 'restored data differs from fixture';
    END IF;
    BEGIN
        INSERT INTO inventory VALUES (1, 'SYNTHETIC-C', 1);
        RAISE EXCEPTION 'primary key constraint missing';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO inventory VALUES (3, 'SYNTHETIC-A', 1);
        RAISE EXCEPTION 'unique constraint missing';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO inventory VALUES (3, 'SYNTHETIC-C', -1);
        RAISE EXCEPTION 'check constraint missing';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO movements VALUES (3, 999, 1);
        RAISE EXCEPTION 'foreign key constraint missing';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO inventory VALUES (3, NULL, 1);
        RAISE EXCEPTION 'not-null constraint missing';
    EXCEPTION WHEN not_null_violation THEN NULL;
    END;
END $$;
'@
        Invoke-Pg 'psql' $psql $verify
    }
    Write-Output 'PASS: restored records and constraints'

    $contents = [System.IO.File]::ReadAllBytes($archive)
    $truncated = Join-Path $root 'truncated.dump'
    [System.IO.File]::WriteAllBytes($truncated, $contents[0..([int]($contents.Length / 2) - 1)])
    $env:PGDATABASE = 'drill_corrupt'
    $previousLocale = $env:LC_ALL
    try {
        $env:LC_ALL = 'C'
        $corruptOutput = & (Join-Path $bin 'pg_restore.exe') --exit-on-error --no-owner --no-acl -d drill_corrupt $truncated 2>&1
        if ($LASTEXITCODE -eq 0) { throw 'Truncated archive unexpectedly restored successfully' }
        if (($corruptOutput -join "`n") -notmatch 'end of file|could not read from input (file|archive)') {
            throw "Expected an archive read error, got: $corruptOutput"
        }
    } finally {
        $env:LC_ALL = $previousLocale
    }
    Write-Output 'PASS: truncated archive rejected'
} finally {
    if ($startAttempted -and -not $started) {
        & (Join-Path $bin 'pg_ctl.exe') -D $data status | Out-Null
        if ($LASTEXITCODE -eq 0) { $started = $true }
        elseif ($LASTEXITCODE -ne 3) { $canRemove = $false }
    }
    if ($started) {
        & (Join-Path $bin 'pg_ctl.exe') -D $data -m fast -w -t 180 stop | Out-Null
        if ($LASTEXITCODE -ne 0) {
            $canRemove = $false
            Write-Error "Could not stop the isolated cluster; inspect $root" -ErrorAction Continue
        }
    }
    try {
        if ($canRemove -and $rootCreated -and (Test-Path -LiteralPath $root)) {
            # The exiting postmaster can briefly keep its inherited startup log handles open.
            for ($attempt = 1; ; $attempt++) {
                try {
                    Remove-Item -LiteralPath $root -Recurse -Force
                    break
                } catch [System.IO.IOException] {
                    if ($attempt -ge 20) { throw }
                    Start-Sleep -Seconds 3
                }
            }
        }
    } finally {
        Get-ChildItem Env: | Where-Object Name -Like 'PG*' | ForEach-Object {
            Remove-Item -LiteralPath "Env:$($_.Name)"
        }
        foreach ($entry in $previousPg.GetEnumerator()) {
            [Environment]::SetEnvironmentVariable($entry.Key, $entry.Value, 'Process')
        }
    }
    if (-not $canRemove) { throw 'Isolated PostgreSQL cluster cleanup failed' }
}
Write-Output 'PASS: isolated recovery drill completed'

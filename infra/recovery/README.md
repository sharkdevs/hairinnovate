# PostgreSQL recovery drill

This Windows-only, synthetic-data drill starts a **new disposable local cluster**,
backs it up with `pg_dump`, and restores into a different, initially empty
database with `pg_restore`. It never accepts a database URL, host, or existing
cluster. Neither mode needs an existing application database, `.env`, Prisma
CLI or external service.

## Run

Install PowerShell 7.2+ and PostgreSQL for Windows locally, including `initdb`,
`pg_ctl`, `createdb`, `psql`, `pg_dump` and `pg_restore`. Use binaries from the
same PostgreSQL installation. Run as a normal Windows user, not an
administrator; `initdb` refuses elevated execution.

From the repository root, use the **commerce drill** against the full reviewed
Prisma migration directory (PostgreSQL 17 tested):

```powershell
$bin = 'C:\Program Files\PostgreSQL\17\bin'
pwsh -NoProfile -File .\infra\recovery\test-drill.ps1 $bin -Migrations .\prisma\schema\migrations
```

The source database owner applies each child directory's `migration.sql` in
name order, with one transaction per file. Confirm the `Applied migration:`
lines match the intended revision. Only supply a trusted, complete local
checkout: SQL is executable. The drill rejects an empty directory, missing or
empty scripts and backslashes (including psql client commands). It runs the
SQL directly; it does not populate or test Prisma's migration history. The
restore target receives **only the dump**, not a second migration or seed.

The commerce fixture links a synthetic branch and location to one SKU, a
completed POS order, its line, cash payment and receipt. After restore the
drill checks that 7 opening units minus 2 sold leave 5 on hand, the sale
references that same order, and 2 x KES 125.25 matches the KES 250.50
capture, paid amount and receipt. It attempts to update and delete the sale
as the restore owner and requires the append-only trigger's rejection. It
also tests rejection of over-reservation and over-capture.

For a **standalone smoke test** without migration files, omit `-Migrations`:

```powershell
pwsh -NoProfile -File .\infra\recovery\test-drill.ps1 $bin
```

This mode tests only two small synthetic tables, their exact records and
primary key, unique, check, foreign key and not-null constraints. It does
not validate the commerce schema.

The test intentionally supplies an invalid inherited `PGHOST` to prove the
drill does not use it, and checks that the original environment is restored.
Expect eight `PASS` lines for commerce with 009, six for earlier commerce
snapshots, or four for smoke. A nonzero exit, missing line or cleanup error
is a failure. Run one cluster at a time on a busy host.
The drill creates a random temporary directory with a user-only Windows ACL,
separate random role passwords, SCRAM authentication and a loopback-only
listener on an ephemeral port. The ephemeral listener is still
reachable by local processes: run on a trusted host under an unprivileged,
dedicated account. PostgreSQL's cluster owner must initialize the isolated
cluster; the backup itself runs under a separate read-only login. The restore
login owns only the two disposable destination databases.

In both modes a write by the backup role must fail with insufficient
privilege (SQLSTATE `42501`). Restoring a truncated archive into a second
empty database must fail with an archive read error, not just a connection
failure. Any partially restored corrupt destination is
discarded with the isolated cluster. The script stops the server and deletes
only its own temporary directory. If stopping fails, it reports and retains
the directory for an operator to investigate; do not delete a running cluster.

## Posted-facts upgrade (009)

For a migration set containing `202612150009_posted_facts`, the drill issues
the synthetic sale and service records **before** applying 009. It first
tries the migration with a negative refund in an uncommitted transaction.
Only an `order_amounts` check failure counts as success for that probe. The
connection closes without committing and the drill upgrades the valid data.
After restore it verifies rejected and approved quote revisions, two dated
settlements and handover, and probes money checks, updates, deletes and
truncation inside a rolled-back transaction.

### Operator preflight

1. Confirm the exact pending migration order and take a protected, tested
   backup. Rehearse against an **isolated, access-controlled restore** at
   the preceding schema version, never an application endpoint. Use the
   migration owner. Set `$clone` to the plain name of that disposable
   database and supply its connection settings securely, not in a URL.
2. Run the actual migration in a rollback-only transaction on that clone.
   This validates existing rows with the same predicates as deployment.
   Budget a maintenance window: validated checks scan tables and take
   exclusive locks. A timeout is not a passing preflight.

   ```powershell
   & "$bin\psql.exe" -X -v ON_ERROR_STOP=1 -d $clone -c 'BEGIN' `
     -c "SET LOCAL lock_timeout = '5s'" `
     -f .\prisma\schema\migrations\202612150009_posted_facts\migration.sql -c 'ROLLBACK'
   if ($LASTEXITCODE) { throw 'Posted-facts preflight failed' }
   ```

3. Stop on any failure. Record the constraint and affected table without
   logging private rows. Reconcile with the responsible owner; do not reset,
   rewrite issued facts, skip validation or mark the migration applied.
   Repeat the rehearsal before using the approved migration runner.

The check uses the reporting identity
`total = subtotal - discountTotal + deliveryFee + COALESCE(taxTotal, 0)`;
it sets no tax rate or tax requirement. Issued lines use
their original price times quantity. Zero amounts, partial collection, later
tenders and refunds remain possible. Checks are per row; reconciling line,
tender and ledger sums across tables remains a separate control. Date
historical fixtures when inserting them, not by changing issued evidence.
An adjustment requires a compensating record or new revision. Restrict DDL
and trigger administration separately: these guards do not protect against
an owner disabling triggers or dropping tables.

## Recorded synthetic rehearsals

On PostgreSQL 17.12, the isolated 009 rehearsal on platform baseline
`2bab202` ran 001 through 006 plus 009, **not** the independently reserved 007/008.
Before 009 the negative-refund probe reproduced the missing bound. With 009,
the invalid upgrade was rejected and the valid populated upgrade, dump and
fresh restore passed all eight checks. This is not an integrated release
test: repeat with the complete migration directory before release.

PostgreSQL 17.12, platform revision `e9e9458cb7f06127f8cdbcbe2061ff77f41dd8c8`:
the commerce command above passed all six checks using a local Git snapshot
of these migration directories in order:

```text
202612150001_initial
202612150002_invariants
202612150003_research_and_attribution
202612150004_access_version
202612150005_line_snapshot
202612150006_offline_notices
```

This records the tested input, not a migration cutoff. The fixture exercises
commerce and stock, not every feature created by the migrations. A separate
negative control using only the initial and research migrations failed after
restore with `Restored ledger allowed an update` (exit 1), as expected when
the invariants migration is absent.

## Production integration and recovery

This drill proves the mechanics on synthetic data only. It is **not** a
production restore, an automated production backup, or an RPO/RTO guarantee.
An actual production release remains blocked until its own authorized restore
has been performed and validated. Decide and document the business-approved
RPO, RTO, backup frequency, retention, recovery owners and review cadence;
none is implied by this fixture.

Before deploying backup automation:

1. Assign separate identities for backup, storage, and recovery. Use a secret
   manager or an access-restricted PostgreSQL password file; never place
   credentials in source, shell history, URLs, logs or command-line arguments.
   Enforce network isolation and verified TLS (`sslmode=verify-full` with a
   trusted CA) for remote connections. Do not expose PostgreSQL publicly.
2. Provision a dedicated backup login with `CONNECT`, schema `USAGE`, table
   `SELECT`, and required sequence privileges; maintain default privileges for
   future objects. Check every schema, partition, extension, large object and
   row-level security policy. A role subject to RLS can fail to dump all rows;
   use only the specifically approved privileges needed for a complete dump.
   Test permissions and fail the job on any error rather than accepting a
   partial backup. Review role access periodically.
3. Use a `pg_dump` client at least as new as the source server and compatible
   with the selected restore server. A custom-format logical backup can use
   `pg_dump --format=custom --no-owner --no-acl --file=<protected-path> <database>`
   with connection settings supplied securely outside the command. Do not
   include a password or URI in that argument. `pg_dump` is a consistent
   single-database snapshot, not a cluster-wide or point-in-time recovery
   strategy. It does not back up cluster roles, tablespaces, configuration,
   external object storage or provider-managed settings; separately protect
   and document these dependencies. Decide separately whether WAL archiving
   and tested physical backups are required for the approved RPO.
4. Encrypt and restrict the archive at rest and in transit, keep an independent
   off-server/off-account copy with appropriate immutability and retention,
   and monitor both backup completion and copy/verification failures. Monitor
   storage capacity, credential expiry and restore-test age. Do not log data,
   secrets or unnecessary personal information.
5. On a scheduled exercise, provision a **fresh, isolated** destination with
   compatible extensions and adequate capacity. Confirm its identity and
   isolation independently before restoring. Never restore over a live database.
   Treat archives as executable SQL: restore only trusted archives under a
   restricted recovery identity and inspect their origin. Run `pg_restore
   --exit-on-error --no-owner --no-acl --dbname=<fresh-database> <archive>`
   using securely supplied connection settings; quarantine and discard the
   destination on any error. Ownership and grants are intentionally not
   restored by those options: reconstruct and verify them from an approved
   deployment procedure.
6. Validate application-specific row counts, critical transactions, migration
   versions, constraints, permissions, extension dependencies and reconciled
   inventory/payment records against trusted evidence. Record the backup
   snapshot time, restore start/end, archive identity/checksum, test result,
   validation evidence, operator and incident/escalation reference without
   exposing sensitive records. Compare measured recovery time and data age
   with approved targets; alert and investigate misses. Use synthetic data
   outside production unless an explicit approved privacy process permits
   otherwise.

If a backup or restore fails, alert the responsible operator, retain protected
failure evidence, investigate and repeat with a fresh destination. Never mark
an archive as proven based only on successful creation or archive listing.

# Platform release package

One Linux/amd64 image runs five separate commands: Next storefront, Next ERP,
compiled Nest API, worker and a one-shot Prisma migrator. There is no seed,
database, payment simulator, provider activation or automatic deployment in the
release. This package does not provision a target or authorize a cutover.

## Build and check one revision

Use a trusted clean checkout at the approved **commit**, Bash, Git, OpenSSL,
Docker Engine with BuildKit/buildx and Compose v2.24.4+ on an isolated Linux
host. Run from the repository root. Use a new private directory outside the
checkout for each release. Keep images private: Next builds contain generated
server-action material. Never pass runtime secrets to the build.

```bash
set -euo pipefail
umask 077
bundle=$(mktemp -d)
git rev-parse HEAD > "$bundle/revision"
bash infra/release/build.sh "$bundle/image.id"
image=$(cat "$bundle/image.id")
bash infra/release/smoke.sh "$image"
docker image save -o "$bundle/image.tar" "$image"
cp infra/release/compose.yaml "$bundle/"
(cd "$bundle" && sha256sum image.tar image.id revision compose.yaml > SHA256SUMS)
```

The build archives selected tracked inputs from HEAD, not local edits, and
uses a [Dockerfile-specific allowlist](https://docs.docker.com/build/concepts/context/#dockerignore-files).
It pins the base by digest, uses the workspace's pnpm version and
[frozen lockfile](https://pnpm.io/10.x/cli/install), generates Prisma and runs
`pnpm build` offline after install. The production install retains the locked
Prisma CLI through the client peer; native engines are copied from the builder.
The image checks that the CLI, schema engine and compiled server imports work.
Update digests and dependencies through reviewed rebuilds. Next generates build
IDs and keys: **promote this image ID, not a rebuild or a mutable tag**.

The [Linux check](../../.github/workflows/release-smoke.yml) runs on PRs,
relevant `delivery/platform` pushes and manual dispatch, with a 25-minute
limit. It builds and smokes only; no registry, deployment, secrets or uploads.
The smoke script requires a full local `sha256:` ID and uses a random Compose
project, no published ports, only internal networks and an empty tmpfs
PostgreSQL 16. Trust authentication is confined to that disposable network.
It migrates, checks database-backed API health and request ID, empty catalogue,
shop rendering and SVG, staff login page and anonymous dashboard rejection.
It then proves the packaged worker's real expiry effect (below). Exit tears
down only that smoke project. Never use the
smoke overlay with real data. This is not a checkout, settlement or UAT test.

**Worker expiry evidence.** After migration the smoke adds one hidden synthetic
product (unpublished, archived, inactive variant, five units) under the
sentinel organisation, so the public catalogue stays empty. In every phase,
while the worker is stopped, it inserts a fresh unpaid online order with a
pending test payment and attempt and a two-unit hold that expired one minute
earlier, in one transaction. A read-only scan of `StockReservation` must be
observed in `pg_stat_user_tables` and still not count. The new worker must then,
within 60 seconds, leave all of these:

- order and payment `CANCELLED`, nothing captured or paid, attempt resolved;
- history exactly `PENDING_PAYMENT>CANCELLED`, `PENDING>CANCELLED` and hold
  `ACTIVE>EXPIRED`, plus one `OrderCancelled` and one
  `StockReservationExpired` outbox event;
- balance back to 5 on hand, 0 reserved, 0 unavailable and no inventory
  movement, so no sale.

Earlier phases' orders must still satisfy the same check. Table scans, worker
heartbeat or a running container are not accepted as proof.

**Rehearse application rollback.** CI builds the candidate and the verified
same-repository revision `15ded4511c770e5be2dec2bb870ea5fde0fd0960` once
each. To repeat with two already loaded images, run
`bash infra/release/smoke.sh "$candidate_id" "$previous_id"`. The single-ID
command above only checks that candidate. The paired run:

1. Migrates with the previous image and inserts a synthetic organisation with
   a fresh UUID. Starts and checks the previous applications.
2. Stops only the applications, applies the candidate migrations on that same
   database and checks the candidate applications.
3. Restarts the previous applications **without migrating**. Each phase reports
   the revision and image ID, checks all four running images, repeats the probes,
   expires its own fresh overdue hold through that phase's worker and verifies
   the same database container and sentinel. The final applied
   Prisma migration IDs and checksums must still match the candidate's.

An incompatible release fails the check. Do not reset the database or silently
advance the baseline. This rehearses the tested paths, not every workflow or a
database restore. If both revisions have identical migrations, the rehearsal
checks application switching, not compatibility with a new schema change.

## Authorized environment only

1. Require green platform checks (including dependency audit and browser tests)
   and image smoke. Record release notes: commit, image ID, approved checksums
   via a separate trusted channel, migration range and compatibility, previous
   bundle, decisions, operator, timestamps and approvals. Retain both bundles
   in protected storage; move the same bytes to staging, then only after UAT
   and explicit approval to production.
2. Use separate hosts/projects, databases, credentials, backups and integrations
   per environment. Provision a private PostgreSQL network with no published
   DB port. Export `PRIVATE_DB_NETWORK` as its Docker network name, `RELEASE_ENV`
   to `staging` or `production` and `RELEASE_SECRETS` to an absolute, protected
   directory outside the checkout. Use a distinct, stable `PROJECT` per target.
3. Supply [Compose secrets](https://docs.docker.com/compose/how-tos/use-secrets/)
   as Node env files readable by the container's `node` user (UID 1000), not
   shell scripts. Each file contains `DATABASE_URL` for its own role on the same
   private target, with TLS as required. `migration.env` gets DDL access only
   for the approved job. `worker.env` and `api.env` use least-privilege runtime
   grants. Only `api.env` takes `STAFF_MFA_KEYS` (single-quoted JSON map of
   enrolled user UUIDs to individual base32 secrets) and the approved
   `PILOT_LOCATION_CODE`. No test callback, fee, seed, provider or browser
   secrets. Never set `CATALOGUE_SNAPSHOT_DATE` or `MERCHANT_MEDIA_DIR`: the
   dated catalogue preview is local review only, and both Next apps refuse to
   start with a snapshot date outside `APP_ENV=local|test`. Verify the target
   independently before migrating.
4. Terminate HTTPS at an approved host proxy; point separate storefront and
   access-restricted ERP origins at `127.0.0.1:3100` and `127.0.0.1:3101`.
   For manual inbox links, export `STOREFRONT_URL` as this environment's
   approved public HTTPS shop origin only, without credentials, path, query
   or fragment. Missing or invalid configuration disables copying, not the inbox.
   Preserve the correct host and scheme. Both Next servers reach the private
   API via [server-side runtime configuration](https://nextjs.org/docs/app/guides/self-hosting#environment-variables);
   do not expose the API, Swagger or database publicly.
5. Freeze imports, reconcile opening stock and tenders, confirm trained pilot
   staff, take an independent database and media backup and verify an
   [isolated restore](../recovery/README.md). Review migrations for backward
   compatibility. Never run parallel migration jobs.

On the authorized host, set `bundle` to the verified release directory. Check
the checksum manifest against the approved record **before** using it:

```bash
set -euo pipefail
select_bundle() {
  (cd "$bundle" && sha256sum -c SHA256SUMS)
  docker image load -i "$bundle/image.tar"
  RELEASE_IMAGE=$(cat "$bundle/image.id")
  [[ $RELEASE_IMAGE =~ ^sha256:[0-9a-f]{64}$ ]]
  [[ $(docker image inspect -f '{{.Id}}' "$RELEASE_IMAGE") == "$RELEASE_IMAGE" ]]
  export RELEASE_IMAGE
}
release() {
  docker compose --env-file /dev/null -p "${PROJECT:?}" -f "$bundle/compose.yaml" "$@"
}
[[ $RELEASE_ENV == staging || $RELEASE_ENV == production ]]
select_bundle
release --profile migration config --quiet
release run --rm --no-deps migrate
release up --wait --wait-timeout 120 api worker storefront erp
release ps
```

The explicit job runs [Prisma migrate deploy](https://www.prisma.io/docs/orm/v6/prisma-client/deployment/deploy-database-changes-with-prisma-migrate)
against `prisma/schema`, not `db push` or reset. Stop on any error. Recheck
`release exec -T api node probe.mjs api` and the corresponding `storefront`
and `erp` probes. Check both public-facing routes through their intended TLS
boundaries. Worker running status alone is not evidence of successful sweeps:
check overdue reservations, failed jobs and queue age. Monitor latency, errors,
DB saturation, checkout/payment exceptions, uptime and certificate expiry.
Use restricted logs; share only elapsed time, outcome and correlation IDs, never
request bodies, URLs with credentials, tokens or customer data.

**Rollback:** pause intake and stop affected processes with
`release stop storefront erp worker api`. Preserve evidence. If the previous
version is compatible with the current schema, set `bundle` to the approved
previous directory, run `select_bundle`, then `release up --wait --wait-timeout 120 api worker storefront erp`
and repeat health and reconciliation checks. Do **not** rerun migrations,
downgrade the database or reverse stock, consent or financial history. If
incompatible or unreconciled, keep intake paused and escalate for a reviewed
forward fix or isolated recovery per the [runbook](../../docs/RUNBOOK.md).

## Verification record (2026-12-15)

On the Windows worktree at app revision `a0940cc`, `corepack pnpm install
--frozen-lockfile`, `pnpm db:generate`, `pnpm --filter @hair/api build` and
`pnpm --filter @hair/worker build` passed. A separate manifest-only
`corepack pnpm install --prod --offline --frozen-lockfile --ignore-scripts`
included Prisma 6.19.3, not embedded PostgreSQL. With generated engines and
compiled files copied into that layout, `node node_modules/prisma/build/index.js
validate --schema prisma/schema` passed. Two `migrate deploy --schema prisma/schema`
runs left four applied migrations on a new loopback PostgreSQL 16.16 cluster.
After a cold-start timeout, a fresh isolated run with a longer readiness window
passed the API probe, catalogue 200/empty, anonymous dashboard 401 and worker
scan increase (8 to 9). Both temporary clusters were stopped and removed.

`docker build --check`, release and merged smoke `docker-compose config`,
shell syntax, image-ID rejection, probe fixture checks and formatting were
checked separately. The context patterns also matched all 178 app/package/schema
inputs at `f8663a9`, including the added declarations. That was an inventory
check, **not** a build of that revision. Docker Desktop returned HTTP 500s
during image pulls; the constrained host did not run the full image, Next
servers or browser journeys.

**Integrated baseline `15ded45`:** the [Linux image run](https://github.com/sharkdevs/hairinnovate/actions/runs/49539912320)
built one image, applied six migrations, passed the shop and ERP probes and
observed a worker reservation scan. That scan-only check is no longer accepted:
the worker heartbeat added after it also reads `StockReservation`. The [platform run](https://github.com/sharkdevs/hairinnovate/actions/runs/49539912243)
passed all five builds and 24 browser cases; the production audit reported no
known vulnerabilities. Neither run exercised two images.

**Paired rehearsal:** on a fresh local PostgreSQL 16.16 cluster, two Prisma
deploys of the baseline retained the sentinel and all six migration IDs and
checksums. A simulated Docker CLI verified the switch order and rejection of
a stale worker image, missing sentinel and changed history.

**Expiry proof:** the fixture and assertion SQL were extracted unchanged from
`smoke.sh` and run on a fresh embedded PostgreSQL 16 cluster with all six
migrations applied directly. For the previous, candidate and rollback holds,
the check returned false before the sweep. A read-only scan was observed
(9→10, 12→13, 22→23) and still returned false. The compiled `sweepExpired` from
`apps/api/dist/worker.js` made each check true and kept earlier ones true. Manual
order cancellation without hold release returned false. Visible public products
and inventory movements both stayed 0. Expiry code and schema are unchanged
between `15ded45` and heartbeat `86ffe39`. Simulated Docker runs passed in
order, failed at once when a scan was accepted and failed after the 60-second
bound with a stale worker; each tore down the project. Docker and Next were not
started locally. The paired Linux run with real images has since passed on the
observed revisions `e897183`, `c34836d`, `c7a5322`, `bffd340`, `c2caa90`,
`b6b2f69` and `617d5d9`.
In each run the previous image `15ded45` applied migrations 001–006 to an empty
database, and the candidate then applied 007, 008 and 009. (The persistent local
pilot was already at 007 and received only 008 and 009.) For example,
[`b6b2f69`](https://github.com/sharkdevs/hairinnovate/actions/runs/49664693458)
ran `15ded45`, `b6b2f69` and `15ded45` again. Each phase logged the read-only negative control
(`PENDING_PAYMENT/PENDING hold=ACTIVE balance=5:2`) and the worker expiry
(`CANCELLED/CANCELLED hold=EXPIRED balance=5:0`), and the run ended
“Application rollback passed with candidate migrations intact”. The
[status log](../../docs/IMPLEMENTATION_STATUS.md#connected-pilot-migrations-008009-and-integrated-candidates)
lists each candidate's run. These images run with `NODE_ENV=production`, where
simulated checkout, POS sales and tenders, returns, workshop settlement and the
WhatsApp simulation are refused; see the [release gates](../../docs/KNOWN_GAPS.md).
No staging or production verification is claimed.

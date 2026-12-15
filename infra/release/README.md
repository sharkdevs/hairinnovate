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
shop rendering and SVG, staff login page, anonymous dashboard rejection and a
worker reservation scan. Exit tears down only that smoke project. Never use the
smoke overlay with real data. This is not a checkout, settlement or UAT test.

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
   secrets. Verify the target independently before migrating.
4. Terminate HTTPS at an approved host proxy; point separate storefront and
   access-restricted ERP origins at `127.0.0.1:3100` and `127.0.0.1:3101`.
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
servers or browser journeys. Require the integrated Linux gate and platform
checks. No staging or production verification is claimed.

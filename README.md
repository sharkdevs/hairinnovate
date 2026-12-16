# Hair Innovate

A custom customer storefront and branch ERP for The Human Hair Centre. Both use a single NestJS API and PostgreSQL stock ledger. This checkout is a local pilot with **synthetic stock, accounts and settlement** for training. A separate, review-only dated catalogue preview can show the merchant's reviewed catalogue for one stock-count date from its own database; see the [runbook](docs/RUNBOOK.md). Neither is connected to a merchant, customer messaging account or production environment.

## Run locally

Use Node 24, Corepack and pnpm 10. Run commands from the repository root.

```shell
corepack enable pnpm
pnpm install --frozen-lockfile
pnpm env:local
pnpm db:generate
docker compose up -d --wait postgres
pnpm db:migrate
pnpm db:seed
pnpm dev
```

If Docker cannot start, run `pnpm db:local` in a separate terminal **instead of** the compose command. This starts native PostgreSQL 16 on loopback port 55432, with persistent data under `.local` and no Docker dependency. Do not start both. `env:local` is a one-time exclusive create: keep the generated `.env` for repeat runs. On Windows without permission to install global Corepack shims, run `corepack pnpm` or enable shims in a private directory on PATH.

Open the [storefront](http://127.0.0.1:3100), [staff ERP](http://127.0.0.1:3101/login), [API health](http://127.0.0.1:4100/api/v1/health), or [OpenAPI](http://127.0.0.1:4100/api/v1/openapi.json). Every route is documented there, and the interactive reference at [`/api/docs`](http://127.0.0.1:4100/api/docs) is turned off when `APP_ENV=production`; a unit test fails if a route loses its tag or summary. The API binds to loopback by default. The worker sweeps expired orders/holds and records consented **offline** notice receipts. See the [runbook](docs/RUNBOOK.md) before changing any environment.

### Synthetic accounts

For a test purchase, choose **Initiate test payment** on the tracking page. An operator can then run `pnpm payment:simulate ORDER_REFERENCE succeed` (or `fail`) on this machine. See the [pilot runbook](docs/RUNBOOK.md) for retry, fulfilment and privacy instructions. There is no live charge or browser-side mark-paid action.

Staff log in as `admin@example.test`, `manager@example.test`, `sales@example.test`, `cashier@example.test`, `inventory@example.test`, `technician@example.test`, `reception@example.test`, `procurement@example.test` or `support@example.test`. The separate buyer context uses synthetic phone `+254700000901`. The local password is the **generated** `SEED_PASSWORD` in the ignored environment file, not a password published in this repository. Seeding won't reset existing credentials, grant an approved trade account, or silently top up sold stock.

### Verify in a separate database

```shell
pnpm env:test
pnpm db:test
```

Leave that terminal running. In another terminal run `pnpm exec playwright install chromium` and `pnpm verify:local`. This uses a different cluster on loopback port 55433 (`hair_test`), not the dev cluster. Close other app servers on ports 3100, 3101 and 4100 before running browser tests; Playwright starts and stops its own servers. Ubuntu CI uses a PostgreSQL 16 service and runs the same gates. Individual gates are `format:check`, `lint`, `db:validate`, `typecheck`, `test:unit`, `test:integration`, `build`, `test:e2e:smoke`, `test:e2e`, and `test:a11y`. Run `pnpm audit --prod --audit-level high` for the release dependency gate.

## Structure and rollout

`apps/storefront` and `apps/erp` are independently built Next.js apps. `apps/api/src` contains identity, catalogue, inventory, commerce, service/CRM and reporting code; `apps/worker` handles timed tasks. `prisma/schema` is a multi-file model with ordered SQL migrations. Shared UI, contracts, input schemas, configuration and pure functions live under `packages/`. See [module conventions](AGENTS.md), [delivery plan](docs/DELIVERY_PLAN.md), [verification status](docs/IMPLEMENTATION_STATUS.md) and [release blockers](docs/KNOWN_GAPS.md).

Optional private research intake: place the reviewed JSON files in `.local/research`, then run `pnpm db:research` against `hair_local`. This local-only command creates unpublished/unpriced product drafts and service leads. It never imports photos, creates sellable variants, assigns branch stock or enables researched offers.

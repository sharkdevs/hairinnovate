# Implementation status

Baseline on 2026-12-15: `master` at `0a5af4f` tracked only `README.md`. `git ls-files` showed no executable app, package manifest, schema, CI workflow or tests. No pre-existing test or build command was available. All 17 specification files plus the local operating contract were read. The documents describe a target system, not an already running implementation.

## Local implementation

The storefront and staff ERP share a versioned API and a PostgreSQL ledger. Implemented paths include staff and buyer identity, catalogue publication and availability, retail/trade checkout, isolated payment settlement, pickup/delivery selection, branch POS and balances, procurement, inventory counts/transfers, service custody and quotes, assisted CRM, opt-in and attribution, and branch reporting. See the [scenario map](REQUIREMENTS_TRACEABILITY.md) for what each boundary must prove. A route or database table alone is not UAT.

Docker Desktop could not bring up its WSL2 distribution (`HCS_E_CONNECTION_TIMEOUT`). The native fallback ran **PostgreSQL 16.16** on loopback, with separate `hair_local` and disposable `hair_test` databases. The test database reported UTF-8 and UTC. The [runbook](RUNBOOK.md) covers startup, shutdown and an independent restore drill. Do not reinitialise existing data to run tests.

Local-only catalogue intake created 51 unpublished product leads and seven service leads. A second import created zero; none of those 51 products had sellable variants. The separate sample catalogue uses synthetic stock, prices and original illustrations; no product photography rights, real stock counts or real fees have been inferred from merchant listings.

## Evidence and limits

- An initial local run passed ten unit tests, 23 PostgreSQL/HTTP integration scenarios, workspace typechecking, lint and all five build targets. These counts describe that revision, not a subsequent browser run.
- Targeted review fixes cover inventory command idempotency, ambiguous guest contact matching, staff-access revocation and avoiding refunds that would strand an outstanding balance. Domain tests exercise a final-unit reservation race, replayed payment evidence, and the difference between a canonical phone match and staff access to a customer profile.
- The first Chromium pass verified tagged landing to checkout and a staff-visible campaign but stopped at pending payment. It also exposed staff workflow and accessible-name failures. Do not infer settlement, handover, trade, accessibility or mobile acceptance from that first pass.
- The integrated rebuild passed all five build targets, all seven workspace typecheck targets plus test typechecking, lint, formatting, 14 unit tests and 30 PostgreSQL/HTTP tests. Four migrations applied without schema drift. The production dependency audit reported no known vulnerabilities.
- The redesigned home uses four original illustrations and variant-level texture filters. At six viewport widths (320–1440 pixels) Chromium found no page overflow or broken media. Desktop and phone followed Curly into its matching product, bag and checkout; the home axe scan passed. A separate 16-case browser run passed 11, including signed offline retail confirmation on desktop and POS settlement on both projects. Service, trade and a mobile tracking assertion required follow-up. These figures are **local**, not GitHub Actions or UAT sign-off.
- Neither a deployed environment, merchant integration nor launch approval has been verified. See [release gates](KNOWN_GAPS.md).

## Checkout, fulfilment and refund review

- Both isolated PostgreSQL databases applied the six migrations, including additive purchase descriptions and offline delivery receipts. The post-migration schema comparison on `hair_test` found no drift.
- The independent recovery rehearsal used PostgreSQL 17.12 and migrations 001–006. It restored a synthetic receipt, POS sale and stock ledger in a fresh target and rejected both a damaged archive and a missing ledger guard. This is not a restore of client data, an offsite backup or an approved recovery-time objective.
- On the persistent **local pilot**, a synthetic pickup order went through the API on loopback. An operator ran the documented simulator against the existing pending intent: the signed failure appeared as `FAILED` in private lookup; a new attempt signed as successful appeared as `SUCCEEDED`. The walkthrough used no real money or outbound messages and did not reset existing data.
- Eleven focused unit cases passed for purchase descriptions, money, option links and the operator guard. PostgreSQL demonstrated rejection of a stale reviewed retail price and delivery fee; a separate run verified the approved trade quantity/price change and recovery from an offline receipt failure. These are engineering checks, not merchant or browser acceptance.
- The previous desktop Chromium release pass exercised retail/CRM, POS, service handover and wholesale reconciliation. Its mobile projects did **not** complete; zero-duration outcomes do not count as mobile passes.
- [Application CI on `e837577`](https://github.com/sharkdevs/hairinnovate/actions/runs/49536465546) passed 19 unit and 38 PostgreSQL/HTTP tests, workspace and test typechecking, formatting, lint and all five builds. Each browser project passed **7 of 12** cases, all 24 with positive durations. Desktop and mobile both passed the separate receiver/cashier/manager/refund-approver counter workflow and exact-variant social handoff; desktop also passed the tagged retail journey through repricing, payment failure/retry, fulfilment and partial-refund tracking. Staff sign-in and the trade contact note still failed in this run; the overall run was red, and its later audit step did not run.

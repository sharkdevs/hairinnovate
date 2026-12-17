# Release gates and unresolved decisions

| Gate                        | Owner / required decision                                                                                        | Safe path meanwhile                                                        |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Data and branding           | Client: approved images, catalogue, prices, sellable units, opening counts, locations, migration sources         | Clearly synthetic fixtures; never publish them as client inventory         |
| Payments and invoicing      | Finance: merchant eligibility, provider, callback verification, reconciliation, tax/invoice/refund rules         | Isolated test adapter; no capture, refund or tax claim                     |
| Delivery and services       | Operations: delivery zones/fees, pickup terms, custody, deposits, collector verification and returns disposition | Test scenarios only, no implied contractual promises                       |
| Wholesale and messaging     | Owner: approved trade terms, credit, opt-ins, Meta onboarding and templates                                      | Disabled credit/live messaging; manual attribution                         |
| Production privacy/security | Responsible lead: MFA enrolment, retention, privacy notice, access/export policy, secrets and incident contact   | Restrict internal routes, synthetic non-production data                    |
| Release                     | Sponsor: staging/production infrastructure, RPO/RTO, offsite backups, restore drill, policy sign-off and UAT     | Run local/CI checks only; never equate them to production readiness        |
| Local pilot data store      | Owner: whether to move `hair_local` (WIN1252) to a UTF-8 cluster, and where protected backups may be kept        | Synthetic Latin-script text only; user-only local backups, never published |
| Dated catalogue preview     | Owner: whether the 2026-11-18 catalogue, prices, photos and counts may be treated as current or opening stock    | Review only on `hair_merchant`; dated not-live notice; fingerprint checks  |

**Dated catalogue preview limits.** Following the [handover](PILOT_HANDOVER.md#catalogue-preview-review-only), shoppers stop before **Add to cart** and staff do not save. The preview does not technically block cart, checkout or ERP writes, so after each review compare a fresh [fingerprint](RUNBOOK.md) with the after-import record, hashes as well as counts. A staff sign-in and sign-out change only `StaffSession`, which is expected and is never rolled back. Any other change is a write: keep the evidence, find what changed and report it. Never overwrite either database or edit rows back; a clean copy is restored alongside, as the runbook describes. Counts show the stock-count date and the location is a neutral stock sheet, not a branch. Product pictures are the merchant's edited photographs and original style illustrations, which their alt text distinguishes. The texture portraits and other page imagery are the same generated illustrative images as in training, not product photos; a finely textured portrait may stand in for a texture the catalogue names differently. The default browser configuration uses the preview ports, so while the preview is up the default suite runs on hosted CI only. Candidate checks may also run locally as an isolated loopback simulation: spare ports bound to 127.0.0.1 and a disposable synthetic `hair_test` database, behind a guard that refuses anything else. That simulation is verification only, not the preview or a pilot. Never point it at 3100, 3101, 4100, `hair_local` or `hair_merchant`, and never run the default configuration locally while the preview is up.

## Connected local pilot: release notes

The pilot database is at migration 009 (see the [status log](IMPLEMENTATION_STATUS.md)). Since the 007 baseline, the integrated candidate adds, on synthetic data only:

- **Shop:** review-bound checkout and delivery choice, campaign context on orders (008), a 1,000-unit bag limit with trade minimum guidance, stale-category recovery, recovery of a lost checkout confirmation that never places a second order, pilot-only notices before details are entered, and distinct pilot support and sign-in contacts.
- **Staff:** worker expiry of unpaid holds, order status/deadline/charge filters, payment review with late-success exceptions, Nairobi-date sales and CSV, POS whole-catalogue search and a warning when a register sale may already be recorded, damaged-unit adjustment, stock transfers and counts, assisted CRM and trade terms, a manual WhatsApp inbox with product links, and custom specification revisions with re-approval.
- **Database (009):** issued details (order lines, receipts, payment callbacks, returns, shipments and delivery events, transfers, counts, goods receipts, inventory commands, and job items, assignments, quotes, materials, quality checks, settlements and handovers) and history tables (movements, status and payment history, custody, approvals, consent, audit) reject edits and truncation. Order, Payment and ServiceJob summaries still update as their workflows advance. Amount columns are checked.
- **Candidate migrations 010–011 (not applied to `hair_local` or `hair_merchant`):**
  - 010 adds the verified buyer to an order, checked to be the order's own customer on an online or trade checkout.
  - 011 lets a buyer record their own marketing decision. Existing staff consent rows keep their staff actor.
  - Both are additive with no backfill. They were rehearsed on disposable synthetic copies, including an exact 009 copy upgraded to 011, with every order and consent row preserved and no drift against a fresh replay.
  - Applying them to a pilot database needs a protected backup first and a reviewed switch.

**Image smoke versus the functional pilot.** The release image runs with `NODE_ENV=production` and `APP_ENV` set to staging or production. Its smoke proves migrations, start-up of the API, worker, shop and ERP, the anonymous boundary, web rendering, hold expiry and an application rollback, all on an empty database. In that mode the API refuses order placement, POS sales and tenders, return requests and decisions, workshop settlement and the WhatsApp simulation. These journeys run only on the local pilot and in disposable CI, against the isolated test adapter. Enabling them in a release needs an implemented and verified commercial payment and messaging adapter, not just credentials, as well as the gates above.

**Domain events.** Orders, payments, stock and jobs record events in the same transaction as each change. Only notice requests have a consumer: the worker's offline notice drain. On the pilot at the `b6b2f69` refresh, all 5 notice requests were processed and 530 events of 23 other types were unprocessed. These are not undelivered messages. A relay, a retention period and any external integration for them need a decision before staging.

## Gaps found by the persona journeys

The 2026-12-17 persona recordings ran every customer type and staff role through the storefront and ERP on synthetic data (see the [status log](IMPLEMENTATION_STATUS.md#erp-redesign-2026-12-17)). Each journey completed what exists and recorded these product gaps instead of simulating them. A later revision the same day closes the items marked **closed**, on synthetic data and pending owner UAT; the [status log](IMPLEMENTATION_STATUS.md#signed-in-retail-service-collection-and-staff-safeguards-later-on-2026-12-17) has the evidence.

- **Registered customer:**
  - Open: there is no sign-up; only a pre-issued account can sign in.
  - **Closed:** the account lists the buyer's own verified retail orders. The buyer can correct their name and allow or decline marketing separately for SMS, WhatsApp and email. These are pilot-only choices: the API refuses them outside a synthetic test or local database, and nothing is sent.
  - **Closed:** a signed-in retail checkout uses the account's name and phone and records the verified buyer; it no longer relies on a phone match.
  - **Closed:** **Order again** rebuilds a past order's options at today's retail prices, subject to stock.
- **Trade buyer:** open. There is no credit limit, payment terms or credit approval screen; credit stays disabled pending policy ([D06](DECISIONS.md)). There is no running balance or statement per trade account; balances exist per order only.
- **Service customer:** **closed.** Service desk staff can print a collection receipt once a completed job's approved total is settled and the handover is verified. Intake still shows its on-screen custody receipt.
- **WhatsApp enquiry:**
  - Open: the inbox cannot reply. No account is connected and live messaging is off, per the messaging gate above.
  - **Closed:** a conversation linked to a customer opens that customer's profile for staff with the profile permission.
- **Procurement to shelf:** **closed.** The inventory role can receive against an outstanding branch purchase order without cost access.
- **Administration:** **closed** for single ordinary roles. A branch administrator can correct a colleague's one ordinary role; this ends that colleague's sessions and is audited. Multi-role, privileged and self changes remain refused by design.

## Pilot approval checklist

None of these is implied by a green run or the local preview:

- [x] Hosted Platform CI and image smoke green on the exact candidate, with every discovered browser journey passing on both projects. Met on `b6b2f69` and `617d5d9` (54 journeys per project), and on `22e5d768`, `eb971d0`, `6df48fe` and `ef7ecb5` (62 per project; `ef7ecb5` checks the final editing fix `2db0ef1`) after `513afe7` failed 5 of 120 browser cases and `8976a44` 1 of 124, then on `4eb2037` (63 per project) and on `8874dfe` (72 per project, the signed-in retail, collection receipt and staff safeguard candidate) (see the [status log](IMPLEMENTATION_STATUS.md)). These runs use synthetic fixtures only, never the dated catalogue. Repeat it for any later code candidate
- [ ] Business review of the preview journeys by the owner and a branch lead (UAT sign-off per scenario)
- [ ] Approved catalogue, prices, images and opening stock counts (training records are synthetic; the local dated preview shows the 2026-11-18 catalogue for review only, which is not approval)
- [ ] Delivery zones and fees, pickup and return terms (none configured; tests pin a synthetic fee)
- [ ] Payment provider, reconciliation and refund policy (only the isolated test adapter exists)
- [ ] Trade terms and any credit policy (credit stays disabled)
- [ ] Messaging opt-in wording and channel onboarding (no live WhatsApp, SMS or email)
- [ ] Named staff accounts, roles and MFA enrolment; privacy notice and retention
- [ ] Hosting, TLS, secrets, offsite backups, monitoring, RPO/RTO and a restore drill on the real environment
- [ ] Decision on the pilot data store gate above

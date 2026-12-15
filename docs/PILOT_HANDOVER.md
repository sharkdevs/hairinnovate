# One-branch pilot rehearsal and handover

This guide trains the people who will run a one-branch pilot rehearsal on the current platform. It walks through the acceptance scenarios using the screens, permissions and checks in the source today. It is **not** a status log, a business acceptance record or a merchant policy. Results belong in the [status log](IMPLEMENTATION_STATUS.md); open decisions stay in [release gates](KNOWN_GAPS.md).

Everything here runs on **synthetic** stock, accounts, customers and settlement in a prepared, isolated rehearsal database. Nothing charges, refunds or delivers real money; no message leaves the system; no merchant, messaging or delivery provider is connected. Example amounts and quantities come from the automated test fixtures. They are not prices, fees, stock counts or trade terms. Never enter real customer details, payment data, client stock or private research into a rehearsal.

## How to read the walkthroughs

| Mark        | Meaning                                                                                                                                                                                                               |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **UI**      | An ordinary pilot action that a trained person with the named role performs in the storefront or staff ERP.                                                                                                           |
| **Local**   | A command the engineer on duty runs on the rehearsal machine. Synthetic only.                                                                                                                                         |
| **Eng**     | Engineer-run evidence that staff do not reproduce by hand: signed or duplicate callbacks, wrong amount or currency, concurrent stock races, direct API calls with the wrong role. Read the named test result instead. |
| **Not yet** | The screen or rule exists, but no current test demonstrates the walkthrough. Observe it only as exploratory and record it as unproven.                                                                                |

Browser tests are in `tests/e2e`, database tests in `tests/integration`. A passing test proves the synthetic case it ran, not the business rule behind it. A sign-off below confirms that a trained person saw the expected outcome on synthetic data; it does not accept the scenario for the business.

## Roles and permissions

The ERP shows only menus a person may use, but the API re-checks each permission on every request (`apps/api/src/auth/roles.ts`). Pilot staff accounts are individual; never share one to work around a missing permission.

| Pilot responsibility    | ERP role        | What the role can do in this rehearsal                                                                                                                                         |
| ----------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Administrator           | `admin`         | Everything a manager can, plus **Staff access** (`users.manage`) and organisation settings                                                                                     |
| Branch manager          | `manager`       | Catalogue and prices, fulfilment and refund requests (`orders.manage`), refund decisions (`payments.refund`), discounts, **Trade**, reports, **Audit**, services, inbox, stock |
| Cashier                 | `cashier`       | **Point of sale** retail sales and balance tenders, order lookup and receipts (`orders.read`); no discount, trade, fulfilment or refund                                        |
| Sales associate         | `sales`         | Counter sales, order lookup, customers, catalogue and stock reads; no fulfilment or refund                                                                                     |
| Stock lead              | `inventory`     | Receive, adjust and transfer stock                                                                                                                                             |
| Purchasing              | `procurement`   | Purchase orders and receiving; can read costs                                                                                                                                  |
| Service desk            | `reception`     | Service intake and management, customers, consent, inbox                                                                                                                       |
| Technician              | `technician`    | **My jobs**: only assigned service work                                                                                                                                        |
| Customer support        | `support`       | **Inbox**, simulated enquiries, customers; sees linked order references but cannot open order detail (needs `orders.read`)                                                     |
| Engineer on duty        | none            | Prepares the rehearsal, runs local commands, reads test evidence, owns release and recovery checks                                                                             |
| Shopper and trade buyer | storefront only | Synthetic customers; the trade buyer signs in with credentials the engineer prepared                                                                                           |

The local seed provides one synthetic account per role (`<role>@example.test`). Its password is the generated `SEED_PASSWORD` in the ignored local environment file; never write it into documents, chat or screenshots. Each staging or production privileged account needs its own MFA key (per-user TOTP in protected `STAFF_MFA_KEYS`); no shared key exists and none is configured for a local rehearsal.

## Preparing the rehearsal (engineer on duty)

1. Use an isolated rehearsal database, never a shared or client database. Start it as in the root [README](../README.md): `pnpm db:migrate`, `pnpm db:seed`, `pnpm dev`, or `pnpm db:local` instead of Docker when Docker is unavailable. Seeding never resets credentials or tops up sold stock.
2. Confirm `http://127.0.0.1:4100/api/v1/health`, the storefront and the ERP sign-in page load. Optionally run the [local availability probe](../infra/observability/README.md); it is a point-in-time loopback sample, not monitoring or a signed-in check.
3. Leave `COMMERCE_TEST_DELIVERY_FEE_KES` unset: only pickup is offered. Delivery is reviewed from browser-test evidence only.
4. If UAT-01 uses research drafts, load only **synthetic** research leads prepared for the rehearsal. Do not run `pnpm db:research` with the private source dossier in a training environment.
5. The storefront has no buyer registration. For the trade walkthrough, the engineer prepares one synthetic buyer with a synthetic phone and a rehearsal-only password, as `tests/e2e/trade.spec.ts` does, and passes it to the buyer privately.
6. Record the commit under test and the start time. Stock enters through **Record goods receipt** (UAT-07), not by editing the database.

The worker checks for overdue holds and processes queued offline notices about every 10 seconds. An unpaid order's hold lasts 15 minutes by default (`COMMERCE_HOLD_MINUTES`, 1–60). Allow for both before judging an expiry or notice step.

## Daily opening (branch manager)

1. Sign in with your own account; check the branch and stock location shown.
2. **Orders:** note `Pending payment` orders and their hold deadlines, and orders waiting at `Processing`, `Ready for pickup` or `Ready for dispatch`.
3. **Services:** follow the due and overdue counts to the jobs; note jobs on hold or awaiting customer approval.
4. **Inventory:** select **Low stock only (balances)** and page through all results; open **Reconciliation** for the pilot location.
5. **Inbox → Review offline notices:** note failed or suppressed items.
6. Ask the engineer on duty to confirm health and that the worker is running. A running worker is not proof of work: the check is that yesterday's overdue holds were released (see closing).

Do not start if health fails, the location is wrong or reconciliation shows an unexplained difference. Log a defect and escalate.

## Acceptance walkthroughs

### UAT-01 — Catalogue and publication

- **Who:** branch manager; shopper.
- **UI:** **Catalogue → Research review**, **Search research**, **Review draft**. The draft opens unpublished with a blank **Retail price**. Replace **Product name**, **URL slug** and **Description** with confirmed rehearsal copy; enter **SKU** and **Retail price**; keep **Active option** ticked; tick **Published in the storefront**; **Save product**.
- **UI (shopper):** **Search products**, texture links, **Product options**; an exact SKU search opens that option and **Add to bag** keeps it.
- **Expected:** only the saved SKU and price are public; research notes, source links and estimates never appear; the new option shows 0 available until stock is received; unpublished or archived products stay out of search and detail; an empty search shows **No matching products**; a price change after adding to the bag is flagged in the bag.
- **Evidence:** `catalogue-review.spec.ts`, `design.spec.ts`, `surfaces.spec.ts`; `tests/integration/platform.test.ts`, `catalogue.test.ts`.
- **Verify before sign-off:** a synthetic unpublished draft is absent from search; no cost or research evidence reaches the shopper.

### UAT-02..05 — Retail bag, checkout, test payment and tracking

- **Who:** shopper; engineer on duty (simulator); branch manager (fulfilment, `orders.manage`).
- **UI — bag and review:** **Add to bag**, **Update quantity**, **Continue to checkout**, contact details, pickup, **Place test order**.
  - Too many units: the bag keeps your quantity and says, for example, _Only 2 of [SKU] can be ordered right now; your bag has 3. Choose 2 or fewer, or remove it._ Use the offered change; nothing is lowered silently.
  - Invalid phone: **Check the highlighted details**.
  - Bag or stock changed during checkout: _Nothing was ordered_ and **Review updated bag**. Review and place the order again.
- **Expected after placing:** an `HI-…` order reference and a private access code; **Pending payment** with the hold deadline in Nairobi time; units reserved (available falls, on hand does not); payment received **KES 0.00**, balance due equals the total.
- **UI + Local — test payment:** on tracking, choose **Initiate test payment** once (**Test payment initiated**). The engineer runs `pnpm payment:simulate HI-… succeed` (or `fail`) with only the public reference. The simulator works only with `APP_ENV=local`, the loopback `hair_local` database and the loopback pilot API; it never runs against `hair_test`, staging or production and prints _No money moved_.
  - While an attempt is pending, do **not** initiate again: that returns the same unresolved attempt. Wait for the simulator result and refresh.
  - After **Failed**, the order stays unpaid; a new attempt may be initiated only while the hold is still open.
  - After the hold expires, the order is cancelled and cannot be paid; the shopper places a new order.
  - On **Succeeded**: **Confirmed**, received equals total, balance **KES 0.00**; the reservation becomes one sale movement.
- **UI — tracking:** `/track`, **Order reference**, **Private access code**, **Look up order**. A wrong code shows an alert and no details.
- **UI — fulfilment (manager or admin):** open the order, tick **I confirm the status change.**, **Update order**: **Processing → Ready for pickup → Completed**. Cashier, sales and support accounts have no fulfilment control.
- **Eng only:** two shoppers racing for the last unit (`commerce.test.ts`); a duplicate callback giving one confirmation, payment, reservation and movement (`payment-replay.spec.ts`); identical checkout retry returning the original order; changed review rejected before any customer record or hold; wrong amount or currency rejected; late success after expiry. Delivery with a synthetic fee through **Ready for dispatch → Shipped → Completed** (`bag-delivery.spec.ts`) stays test-only until fees and zones are approved.
- **Verify before sign-off:** after a failed then successful attempt there is exactly one paid order; on hand fell by the units sold and reserved returned to its earlier value; tracking never shows another customer's order or the delivery address.

### UAT-06 — Counter (assisted) retail sale with partial payment

- **Who:** cashier or sales (sale and balance); branch manager (discount, `discount.apply`).
- **UI:** **Point of sale** → **Product option**, **Quantity**, **Stock location**, confirm the location, enter the test cash tender, **Record sale**. Find the order by `HI-…` or `RCT-…`. On the order, **Additional cash tender** → **Record payment**; **View receipt** / **Print receipt**.
- **Expected (test example):** two units at KES 50.25 = KES 100.50; tendering KES 25.50 previews a KES 75.00 balance; sale, tender, receipt and stock movement post together. **Record sale** is unavailable when the location has too few units. A reprint keeps the original sale and tender details. The quote does not reserve stock.
- **Separation:** cashiers see no **Apply a discount** or **Sale channel** control; only a manager or admin can apply a discount.
- **Customer history:** search a customer by name or phone and open an older order (`orders.read`); searching from the counter keeps the basket, location and channel.
- **Evidence:** `counter.spec.ts`, `counter-receipt.spec.ts`, `crm-history.spec.ts`; `tests/integration/counter.test.ts`.
- **Verify before sign-off:** the order balance equals total minus tenders; stock fell only at the selling location.

### Approved wholesale (trade) sale

- **Who:** branch manager (terms, `trade.manage`); trade buyer; manager or admin at the counter.
- **UI — terms:** **Trade** → **Create base price list** (**List name**, **Variant**, **Trade unit price (KES)**, **SKU minimum units**); **Assign branch price list** (**Base price list**, **Minimum units**); **Create trade account** (**Customer**, **Business name**, **Branch price list**); set **Account status** to approved and **Save account status**.
- **UI — buyer:** sign in on the storefront **Account** page with the prepared phone and password, **Add to bag**, **Review approved trade pricing**, **Place test trade order**, then the test-payment steps above.
- **UI — counter:** a manager or admin chooses **Sale channel** `TRADE` and an **Approved trade customer**. A trade counter sale takes no discount and must be fully tendered: anything else shows _Trade orders require full approved pricing and settlement._
- **Expected (test example):** KES 25.00 per unit with a two-unit minimum; one unit shows **Trade quote not available**; two units show **Trade quote** with KES 50.00. Retail shoppers and other buyers never see trade terms. Credit is disabled.
- **Evidence:** `trade.spec.ts`, `counter.spec.ts`; `tests/integration/operations.test.ts`, `bag.test.ts`.
- **Verify before sign-off:** the trade order appears once under **Sales by channel**. Rehearsal terms and buyer approval are synthetic; real terms need the owner's decision in [release gates](KNOWN_GAPS.md).

### Simulated WhatsApp enquiry linked to a shopper order

- **Who:** customer support (enquiry, link); synthetic shopper; manager (opening the order).
- **UI:** **Inbox → Simulate WhatsApp enquiry**: **Test event ID**, **Synthetic phone number**, **Enquiry text**, **Record simulated enquiry**. On the contact record, assign it under **Team member** → **Assign record** (a staff member, not the customer).
- **UI (shopper):** with the same synthetic phone, place a pickup order and note its `HI-…` reference.
- **UI (support):** reload the record; under **Order attribution**, optionally **Search orders** by reference; pick it in **Related customer order**, add **Campaign (optional)**, **Link order**.
- **Expected:** resending the same event ID with different text is rejected and keeps one enquiry; one customer for that phone; the linked order stays **Pending payment** until paid. Support sees the order reference but only staff with `orders.read` can open it. This records what staff entered; it proves no message was sent or received, and attribution counts are not added to sales.
- **Evidence:** `whatsapp-intake.spec.ts`, `trade.spec.ts` (manual channel), `crm-history.spec.ts`.

### UAT-07..08 — Receiving, adjustments, transfers, counts and holds

- **Who:** stock lead; purchasing; branch manager to review. Detail: [stockroom guide](STOCKROOM.md).
- **UI — receiving:** **Procurement** → page to the purchase order → **Record goods receipt**; match supplier, location and variant; delivery reference and accepted, damaged and short units; **Post receipt**.
- **Expected (test example):** 3 accepted, 1 damaged, 1 short → 4 on hand, 1 unavailable, 3 available; purchase order **Partially received**. Short units never enter stock.
- **UI — damaged unit:** **Adjust stock**, **Stock affected** = unavailable, −1 with a reason, **Record adjustment** → 3 on hand, 0 unavailable, 3 available. The history row links to its audit event.
- **UI — threshold:** **Edit reorder threshold** → **Save threshold**. At 3 the balance shows **Low stock**.
- **Not yet as browser journeys:** **Transfer stock** and **Record a stock count** (**Counted units**, **Count reason**, **Post count**). Transfers, count variance and hold expiry are proven in `tests/integration/inventory.test.ts`; expiry by the packaged worker in the [release smoke](../infra/release/README.md).
- **Expected for holds:** after the deadline and the next worker pass, an unpaid order is cancelled, its reserved units become available again and no sale is posted.
- **Verify before sign-off:** **Reconciliation** shows on hand and unavailable matching movement totals and reserved matching active holds; each movement shows actor, Nairobi time and reason.

### UAT-09..12 — Service jobs

- **Who:** service desk or manager (intake, assignment, quote, settlement); technician; customer.
- **UI — intake:** customer, service type, item, **Phone number verified with customer in person**, condition, instructions and expected collector; **Create job and issue receipt**. **Reveal private code** shows the private service code **once**. Give it to the customer on the receipt; do not photograph or store it elsewhere. The **job number** stays on the job and is searchable later under **Job number, item, customer name or phone**; the code is not. Resubmitting the same request shows _This request was already received_ and no code.
- **UI — assignment and quote:** **Assign technician → Save assignment**; **Update work stage** to assessment; **Issue a quote revision** with scope, priced lines and an optional deposit, **Issue quote**. A deposit above the total shows _deposit cannot be more than the quote total_ and keeps the entries.
- **UI — customer approval:** on the storefront service status page, **Job number or job ID from receipt** and **Private service code**; review the revision, tick **I have reviewed this revision and confirm my decision.**, **Record decision**. A changed scope or price issues a new revision; approving an older one is rejected.
- **UI — work and QC (technician):** **My jobs** shows only assigned jobs; **Update work stage** to in progress; **Post material movement** (stock falls; too few units are rejected); quality check. A failed check returns to in progress; a pass makes the job **Ready for collection**.
- **UI — settlement and handover:** **Record test settlement** (simulated offline confirmation, not money). **Verify and hand over**: collector name, the customer's private code, **Collector acknowledgement**, tick **I verified the collector in person.**, **Complete handover**.
- **Expected:** handover is blocked until fully settled; a wrong collector or code is rejected; every change appears in the job history.
- **Not yet:** photo consent. `PHOTO` is only a consent channel on the customer record; no photo workflow is tested, so do not take or store customer photos.
- **Evidence:** `service-desk.spec.ts`, `service-receipt.spec.ts`, `service-workload.spec.ts`, `journeys.spec.ts`; `tests/integration/operations.test.ts`, `service-desk.test.ts`.
- **Verify before sign-off:** consumed materials match the stock movement; the job reached **Completed** only after settlement and verified handover.

### UAT-13 — Return and refund

- **Who:** requester with `orders.manage` (manager or admin); a **different** person with `payments.refund` (manager or admin) decides. Cashier, sales and support cannot request or decide.
- **UI — request:** on the order's captured payment, **Request a test refund**: **Refund amount**, **Reason for refund**, **Return item (optional)**, **Returned quantity**, **Condition of returned item**, **Stock disposition** (**Quarantine**, **Restock** or **Discard**); confirm and **Submit for approval**.
- **UI — decision:** another manager or admin chooses **Refund decision** (**Approve test refund** or **Reject request**), **Decision reason**, confirms the original tender and disposition, **Record decision**. The requester never sees the decision form, and the API rejects a self-approval (_An independent approver is required_).
- **Expected:** the refund is tied to the original tender and cannot exceed what was captured or returned; an approved partial refund shows **Partially refunded**, and tracking shows **Refunded** without a new balance due. A replayed decision does not refund twice. Before an online order is fulfilled, a partial refund is rejected (a full reversal remains possible); a counter deposit refund cannot leave an unpayable balance. A quarantined return adds an unavailable unit. One offline notice may be queued for a consented customer; an anonymous counter refund needs none.
- **Not yet:** only **Quarantine** is test-evidenced; rehearse **Restock** and **Discard** as exploratory. Return windows and refund rules are a finance decision.
- **Evidence:** `journeys.spec.ts`, `counter.spec.ts`; `tests/integration/commerce.test.ts`.

### UAT-14 — Access, audit and data protection

- **Who:** administrator; branch manager; engineer on duty.
- **UI:** **Staff access** (admin only): create staff from the assignable roles, deactivate an account. **Audit** (manager or admin): search by event or entity ID.
- **Expected:** a deactivated person's existing session stops working, and reactivation does not restore it; a technician is redirected away from desk pages and cannot search customers; fulfilment, refund decisions, discounts, trade terms and cost are separate permissions; logs and queue signals carry request IDs, never contacts or tokens.
- **Eng only:** direct API calls with the wrong role are denied (`tests/integration/platform.test.ts`, `telemetry.test.ts`). Per-user MFA is a staging and production requirement, not rehearsed locally.
- **Evidence:** `staff-directory.spec.ts`, `service-desk.spec.ts`.

### UAT-15 — Reports and closing reconciliation

- **Who:** branch manager (`reports.read`; **Payment review** also needs `orders.read`).
- **UI:** **Reports → Sales by channel**; **Payment review**, **Business date (Nairobi)**, **View closing**; **Payment ID or provider reference**, **Find payment**; **Download sales CSV (no cost data)**.
- **Expected:** unpaid and cancelled orders are not sales; captures and approved refunds reconcile by branch, currency and Nairobi date; an empty date shows _No tenders or approved refunds on this date_; a partial reference shows _No matching payment_. Overlapping attribution counts are never summed; margin needs `cost.read` and is never inferred from a missing cost.
- **Evidence:** `payment-review.spec.ts`, `trade.spec.ts`, `service-workload.spec.ts`; `tests/integration/payment-review.test.ts`.

## Offline notices and consent

On the customer record, **Record consent decision → Save decision** per channel. After the next worker pass, a consented service-receipt notice appears in **Inbox → Review offline notices** as **Queued** or recorded. Withdrawing consent first gives **Suppressed / Consent withdrawn**; a new grant does not revive an old request. An exhausted request stays failed. A recorded receipt is not an external message: never send it yourself or edit the database (`notices.spec.ts`).

## Daily closing (branch manager with engineer on duty)

1. **Payment review** for the business date: every tender and approved refund matches an order; search by reference, not screenshot. Leave unmatched or late confirmations unresolved and log them.
2. **Orders:** no `Pending payment` order is past its deadline after a worker pass; expired ones show cancelled with stock released.
3. **Reconciliation** for each rehearsal SKU: on hand, unavailable and reserved match movements and active holds.
4. **Services:** jobs ready for collection show their settlement; nothing was handed over unpaid.
5. **Review offline notices:** no unexpected failures.
6. Record differences and any error request IDs in the defect log. Sign out.

## When a step fails

1. Stop that activity. Do not start a new sale, initiate another payment while one is pending, change a status by hand or edit the database.
2. Log a defect (below) with the reference (`HI-`, `RCT-`, job number) and the request ID if shown. Never record private codes, passwords, phone numbers or tokens.
3. Read the order or job timeline before acting. A command that failed before posting may be submitted again once the cause is fixed; if it may have posted, ask the engineer to check by reference first.
4. Payment declined or simulator rejected: check tracking and the hold deadline. Never record a manual success.
5. Stock difference: trace actor, time, reason and source; correct only with a reasoned **Adjust stock** by `inventory.adjust`; never alter posted history.
6. Engineer on duty: check health, worker and logs; if data integrity is in doubt, pause intake and follow [go / no-go and rollback](#go--no-go-and-rollback).

## Defect and retest log

Keep this log in the private rehearsal record, not in the repository or a public issue. Use roles, not names, here; record people in the private record.

| Severity | Meaning                                                                                                  |
| -------- | -------------------------------------------------------------------------------------------------------- |
| P1       | Wrong money, stock or access, data exposure, or loss of history. Stop the affected activity; blocks go.  |
| P2       | A scenario cannot be completed or reconciled. Blocks sign-off of that scenario until fixed and retested. |
| P3       | Workable with a documented step, but misleading or slow. Fix or accept explicitly before go-live.        |
| P4       | Cosmetic or wording. Track for later.                                                                    |

| ID  | Scenario | Severity | Steps (references only) | Expected | Actual | Responsible owner (role) | Fix revision | Retest result | Retest sign-off (role, date) |
| --- | -------- | -------- | ----------------------- | -------- | ------ | ------------------------ | ------------ | ------------- | ---------------------------- |
|     |          |          |                         |          |        |                          |              |               |                              |

## Handover to support

Before the rehearsal ends, the branch manager gives the engineer on duty and the support lead:

- the commit and image under test, the rehearsal database name and the time window;
- open items by reference only: unpaid orders, unresolved payments, stock differences, jobs in progress, failed notices and open defects with severity;
- who holds which role, and which rehearsal accounts must be deactivated afterwards;
- the **Eng only** and **Not yet** limitations from this guide.

Support works from references and request IDs, never reinitiates an unresolved payment or edits data, and escalates financial or stock differences to the branch manager.

## Sign-off sheet

Each responsible role signs only for what that person saw on synthetic data. Record names in the private rehearsal record.

| Scenario                    | Responsible role          | Expected outcome seen (yes / no / not rehearsed) | Open defects (IDs) | Retest signed (role, date) |
| --------------------------- | ------------------------- | ------------------------------------------------ | ------------------ | -------------------------- |
| UAT-01 catalogue            | Branch manager            |                                                  |                    |                            |
| UAT-02..05 checkout/payment | Branch manager + engineer |                                                  |                    |                            |
| UAT-06 counter sale         | Cashier                   |                                                  |                    |                            |
| Trade sale                  | Branch manager            |                                                  |                    |                            |
| Simulated enquiry           | Support lead              |                                                  |                    |                            |
| UAT-07..08 stock            | Stock lead                |                                                  |                    |                            |
| UAT-09..12 service          | Service desk + technician |                                                  |                    |                            |
| UAT-13 refund/return        | Requester + approver      |                                                  |                    |                            |
| UAT-14 access/audit         | Administrator             |                                                  |                    |                            |
| UAT-15 reports/closing      | Branch manager            |                                                  |                    |                            |
| Opening, closing, handover  | Branch manager + engineer |                                                  |                    |                            |

## Go / no-go and rollback

A completed rehearsal is a training record, **not** a go-live decision. Go-live also needs every gate in [release gates](KNOWN_GAPS.md) and the conditions in the [runbook](RUNBOOK.md) (approved catalogue and opening stock, merchant and policy decisions, TLS, secrets, per-user MFA, backups, monitoring, staff training and business UAT), plus a named sponsor's approval.

- **No-go:** any open P1, a P2 in a signed scenario, an unreconciled tender or stock difference, a failed health check, missing role separation or an unresolved gate. Keep intake paused and escalate.
- **Release:** deploy only the tested image from the [release package](../infra/release/README.md) after the authorized environment's approval. Migrations run once per environment before compatible apps start.
- **Rollback:** pause intake, stop the applications and start the previous compatible image without migrating, as in the release guide. Never downgrade the database or reverse stock, consent or financial history.
- **Recovery:** follow the [PostgreSQL recovery drill](../infra/recovery/README.md) for backup, restore into another database and verification. A drill on synthetic data is not a client restore or an agreed RPO/RTO.

# One-branch pilot rehearsal and handover

This guide trains the people who will run a one-branch pilot rehearsal on the current platform. It walks through the acceptance scenarios with the screens and checks that exist today. It is **not** a status log, a business acceptance record or a merchant policy. Results belong in the [status log](IMPLEMENTATION_STATUS.md); open decisions stay in [release gates](KNOWN_GAPS.md).

Everything here runs on **synthetic** stock, accounts, customers and settlement. Nothing charges, refunds or delivers real money; no message leaves the system; no merchant, messaging or delivery provider is connected. Example amounts and quantities come from the automated test fixtures and are not prices, fees, stock counts or terms. Never enter real customer details, card or mobile-money data, or client stock into a rehearsal environment.

## How to read the walkthroughs

| Mark        | Meaning                                                                                                                                                                                                                                                 |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **UI**      | An ordinary pilot action a trained person performs in the storefront or staff ERP.                                                                                                                                                                      |
| **Local**   | An operator command on the rehearsal machine against the local database, such as the test-payment simulator. Synthetic only.                                                                                                                            |
| **Eng**     | Engineer-run evidence that a person cannot or should not reproduce by hand: signed callbacks, duplicate or replayed deliveries, wrong amount/currency, concurrent stock races, direct API role checks. Read the named test result; do not improvise it. |
| **Not yet** | The screen exists or the rule is required, but no current test demonstrates the walkthrough. Rehearse it only as an exploratory observation and record it as unproven.                                                                                  |

Browser tests are in `tests/e2e`, database tests in `tests/integration`. A passing test proves the synthetic case it ran, not the business rule behind it. A sign-off below confirms that the trained person saw the expected outcome on synthetic data; it does not accept the scenario for the business.

## Roles

Staff sign in individually. The local seed provides one synthetic account per role (`<role>@example.test`); the password is the generated `SEED_PASSWORD` in the ignored local environment file and is never shared in documents, chat or screenshots. Pilot staff accounts are created per person through the staff directory, not shared.

| Pilot responsibility      | ERP role                      | Relevant permissions (from `apps/api/src/auth/roles.ts`)                                       |
| ------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------- |
| Branch manager / approver | `manager` (`admin` for setup) | `payments.refund`, `discount.apply`, `trade.manage`, `reports.read`, `cost.read`, `audit.read` |
| Cashier                   | `cashier`                     | Counter sales, orders, customers; no discount, trade channel or refund decision                |
| Sales associate           | `sales`                       | Sales, customers, catalogue and stock reads                                                    |
| Stock lead                | `inventory`                   | `inventory.receive`, `inventory.adjust`, transfers                                             |
| Purchasing                | `procurement`                 | Purchase orders, receiving, cost reads                                                         |
| Service desk              | `reception`                   | Service intake, customers, consent and communications                                          |
| Technician                | `technician`                  | Only their assigned service work                                                               |
| Customer support          | `support`                     | Inbox, simulated enquiries, customer and catalogue reads                                       |
| Engineer on duty          | none in the ERP               | Runs local commands, reads test evidence, owns the release and recovery checks                 |
| Shopper / trade buyer     | storefront only               | Synthetic customer; the trade buyer uses the separate buyer sign-in with a synthetic phone     |

Hiding a menu is not the control: the API re-checks the role on every request. A person who needs more access is granted a role by an administrator after a direct access check (UAT-14); never share an account to work around a missing permission.

## Before the rehearsal (engineer on duty)

1. Use an isolated rehearsal database, never a shared or client database. Start it as in the root [README](../README.md): `pnpm db:migrate`, `pnpm db:seed`, `pnpm dev` (or `pnpm db:local` when Docker is unavailable). Seeding never resets credentials or silently tops up sold stock.
2. Confirm `http://127.0.0.1:4100/api/v1/health`, the storefront and the ERP sign-in page load. Optionally run the [local availability probe](../infra/observability/README.md); it is a point-in-time loopback sample, not monitoring or a signed-in check.
3. Leave `COMMERCE_TEST_DELIVERY_FEE_KES` unset in the rehearsal environment: only pickup is offered. Delivery is rehearsed only from the browser test evidence, which pins a synthetic fee in `hair_test`.
4. Record the commit under test and the time. Rehearsal stock is posted through **Record goods receipt** in the ERP (UAT-07), not by editing the database.

## Daily opening (branch manager)

1. Sign in with your own account; check the branch and stock location shown.
2. **Orders:** look for `Pending payment` orders and their hold deadlines, and orders waiting at `Processing`, `Ready for pickup` or `Ready for dispatch`.
3. **Service:** follow the due and overdue counts to the jobs list; check jobs on hold or awaiting customer approval.
4. **Inventory:** select **Low stock only (balances)** and page through all results; open **Reconciliation** for the pilot location.
5. **Inbox → Review offline notices:** note failed or suppressed items.
6. Ask the engineer on duty to confirm the worker is running. A running worker is not proof of work done: the check is that overdue holds from the previous day were released (see closing).

Do not trade if health fails, the location is wrong or reconciliation shows an unexplained difference. Escalate (see [Recovery](#when-a-step-fails)).

## Acceptance walkthroughs

### UAT-01 — Catalogue and publication

- **Who:** branch manager (catalogue), shopper.
- **UI:** In the ERP open **Catalogue → Research review**, choose **Review draft**. A research draft starts unpublished with a blank price; enter a confirmed SKU and price and **Save product**. On the storefront, use **Search products**, texture links and **Product options**; an exact SKU search opens that option and **Add to bag** keeps it.
- **Expected:** unpublished or archived products never appear in public search or detail; an empty search shows **No matching products**; price shows in KES with two decimals; cost and research evidence are never shown publicly; a newly published option shows zero available until stock is received. If a price changes after an item is in the bag, the bag warns.
- **Evidence:** `catalogue-review.spec.ts`, `design.spec.ts`, `surfaces.spec.ts`; `tests/integration/platform.test.ts`, `catalogue.test.ts`.
- **Verify before sign-off:** a synthetic unpublished item is absent from search; no cost field is visible to the shopper.

### UAT-02..05 — Retail bag, checkout, test payment and tracking

- **Who:** shopper, engineer on duty (simulator), branch manager or sales (fulfilment).
- **UI — bag and review:** **Add to bag**, change quantity with **Update quantity**, **Continue to checkout**, enter contact details and choose pickup, then **Place test order**.
  - Too many units: the bag keeps your quantity and says, for example, _Only 2 of [SKU] can be ordered right now; your bag has 3. Choose 2 or fewer, or remove it._ Use the offered change; the system never lowers it silently.
  - Invalid phone: **Check the highlighted details** with a Kenyan mobile prompt.
  - Bag changed in another tab or stock changed mid-checkout: _Nothing was ordered_ and **Review updated bag**. Review and confirm again.
- **Expected after placing:** order reference `HI-…` and a private access code; status **Pending payment**, with the hold deadline in Nairobi time; the units are reserved (available falls, on hand does not). Payment received **KES 0.00**; balance due equals the total.
- **UI + Local — test payment:** on the tracking page choose **Initiate test payment** (**Test payment initiated**). The engineer runs `pnpm payment:simulate HI-… succeed` (or `fail`) using only the public order reference. A failure shows **Failed** and leaves the order unpaid; initiate a new attempt before retrying. Success shows **Confirmed** and **Succeeded**, received equals total and balance **KES 0.00**; the reservation becomes a sale movement.
- **UI — tracking:** `/track` with **Order reference**, **Private access code**, **Look up order**. A wrong code shows an alert and no details.
- **UI — fulfilment:** in the ERP open the order, tick **I confirm the status change**, **Update order**: **Processing → Ready for pickup → Completed**. Shopper tracking then shows completion and no hold.
- **Eng only:** stock race between two shoppers (`commerce.test.ts` reservation race); duplicate callback delivered twice (one confirmation, one payment, one reservation and one movement — `payment-replay.spec.ts`); identical retry returns the original order; changed review rejected before any customer record or hold; wrong amount or currency rejected; late success after expiry. Delivery with a synthetic fee through **Ready for dispatch → Shipped → Completed** (`bag-delivery.spec.ts`) is test-only until a delivery fee and zones are approved.
- **Verify before sign-off:** after a failed then successful attempt there is exactly one paid order; on hand fell by the units sold and reserved returned to its prior value; tracking never shows the delivery address or another customer's order.

### UAT-06 — Counter (assisted) sale with partial payment

- **Who:** cashier; branch manager for discounts.
- **UI:** **Open point of sale** → choose **Product option**, **Quantity** and **Stock location**; confirm the location. Enter the cash tender and **Record sale**. Find the order by `HI-…` or the `RCT-…` receipt. Collect the rest with **Additional cash tender**; use **View receipt** / **Print receipt**.
- **Expected (test example):** two units at KES 50.25 total KES 100.50; a KES 25.50 tender previews a KES 75.00 balance; the sale, tender, receipt and stock movement post together. **Record sale** is disabled at a location with no available units. A reprinted receipt keeps the original sale and tender details. The quote is read-only and does not reserve stock.
- **Separation:** a cashier has no discount or trade-channel control; only a role with `discount.apply` can apply an authorized discount.
- **Customer history (sales/support):** search the customer by name or phone, open an older order; searching from the counter keeps the basket, location and channel.
- **Evidence:** `counter.spec.ts`, `counter-receipt.spec.ts`, `crm-history.spec.ts`; `tests/integration/counter.test.ts`.
- **Verify before sign-off:** the outstanding balance on the order equals total minus tenders; stock at the selling location fell by the sold units only.

### Approved wholesale (trade) sale

- **Who:** branch manager (terms), trade buyer, manager at the counter.
- **UI:** the manager creates **Base prices** (trade price and minimum per SKU), a **Branch price list**, then a trade account and sets it **APPROVED**. The buyer signs in on the storefront; at the counter a manager may choose **Sale channel: TRADE** and an **Approved trade customer**.
- **Expected (test example):** KES 25.00 per unit with a two-unit minimum; one unit shows **Trade quote not available**; two units show **Trade quote** with a KES 50.00 subtotal. Retail shoppers and other buyers never see trade terms; a discount resets to zero on an approved trade quote. Credit is disabled; trade orders are paid like any other.
- **Evidence:** `trade.spec.ts`, `counter.spec.ts`; `tests/integration/operations.test.ts`, `bag.test.ts`.
- **Verify before sign-off:** the trade order appears once under **Sales by channel → Trade**. Trade prices, minimums and buyer approval used in rehearsal are synthetic; real terms need the owner's decision in [release gates](KNOWN_GAPS.md).

### Simulated WhatsApp enquiry to assisted sale

- **Who:** customer support, sales.
- **UI:** **Inbox → Simulate WhatsApp enquiry → Record simulated enquiry**; **Assign record** to the customer, then **Find contacts**, **Search orders**, **Link order** to the matching branch order.
- **Expected:** one enquiry per event; a linked retail order stays `Pending payment` until paid. It records what staff report; it does not prove any message was sent or received, and attribution counts are not added to sales.
- **Evidence:** `whatsapp-intake.spec.ts`, `crm-history.spec.ts`.

### UAT-07..08 — Receiving, adjustments, transfers, counts and holds

- **Who:** stock lead, purchasing; branch manager for review. See the [stockroom guide](STOCKROOM.md) for detail.
- **UI — receiving:** **Procurement** → page to the purchase order → **Record goods receipt**; match supplier, location and variant, enter the delivery reference and accepted/damaged/short units, **Post receipt**.
- **Expected (test example):** 3 accepted, 1 damaged, 1 short → 4 on hand, 1 unavailable, 3 available; purchase order **Partially received**. Short units never enter stock.
- **UI — damaged unit:** **Adjust stock**, **Stock affected** = unavailable, −1 with a reason, **Record adjustment** → 3 on hand, 0 unavailable, 3 available. The history row links to its audit event.
- **UI — threshold:** **Edit reorder threshold** → **Save threshold**. At 3, the balance shows **Low stock**. _Not set_ disables the warning; zero warns at zero.
- **UI — Not yet as a browser journey:** **Transfer stock** and **Record a stock count** (**Counted units**, **Count reason**, **Post count**) exist; transfers, count variances and hold expiry are proven in `tests/integration/inventory.test.ts`, and expiry by the packaged worker in the [release smoke](../infra/release/README.md).
- **Expected for holds:** an unpaid order past its deadline is cancelled by the worker; its reserved units return to available; no sale movement is posted.
- **Verify before sign-off:** **Reconciliation** shows on hand and unavailable matching movement totals and reserved matching active holds for the rehearsal SKUs; every movement shows actor, Nairobi time and reason.

### UAT-09..12 — Service jobs

- **Who:** service desk (intake), branch manager (assignment, quote, settlement), technician, customer.
- **UI — intake:** capture customer, service type, item, in-person-verified phone, condition, instructions and expected collector; **Create job and issue receipt**. The job number and private code are shown **once**: hand the receipt to the customer; do not photograph or store the code elsewhere. Resubmitting the same intake creates one job.
- **UI — assignment and quote:** **Assign technician → Save assignment**. Move to assessment; **Issue a quote revision** with scope, priced lines and an optional deposit; **Issue quote**. A deposit above the total shows _deposit cannot be more than the quote total_ and keeps the entries.
- **UI — customer approval:** on the storefront service status page, the customer enters the job number and private code, reviews the revision, ticks **I have reviewed this revision and confirm my decision** and **Record decision**. Any change of scope or price issues a new revision; approving an older revision is rejected.
- **UI — work and QC:** the technician sees only assigned jobs; **Update work stage** to **In progress**; issue materials with **Post material movement** (stock falls; insufficient stock is rejected); move to quality check. A failed check returns to in progress; a pass makes the job **Ready for collection**.
- **UI — settlement and handover:** **Record test settlement** (simulated offline; not money). **Verify and hand over** needs the collector's name, the customer's private code, a **Collector acknowledgement** and the tick **I verified the collector in person.**, then **Complete handover**.
- **Expected:** handover is blocked until the job is fully settled; a wrong collector or code is rejected; every status change is in the job history.
- **Not yet:** photo consent. `PHOTO` exists as a consent channel on the customer record, but no photo-capture workflow is tested; do not take or store customer photos in the pilot.
- **Evidence:** `service-desk.spec.ts`, `service-receipt.spec.ts`, `service-workload.spec.ts`, `journeys.spec.ts`; `tests/integration/operations.test.ts`, `service-desk.test.ts`.
- **Verify before sign-off:** material consumption matches the stock movement; the job reached **Completed** only after settlement and verified handover.

### UAT-13 — Return and refund

- **Who:** requester (sales, cashier or manager), an **independent** approver with `payments.refund`.
- **UI:** open the order, **Request a test refund**: **Refund amount**, **Reason for refund**, optionally **Return item**, **Returned quantity**, **Condition of returned item** and a disposition, then **Submit for approval**. A different approver opens **Refund decision**, checks the original tender and **Record decision**.
- **Expected:** the requester has no decision control; the refund links to the original tender and cannot exceed what was captured; an approved partial refund shows **Partially refunded** and **Refunded** on tracking without creating a new balance due. A replayed approval does not refund twice. Before an online order is fulfilled, a partial refund is rejected (a full reversal remains possible) and fulfilment is not blocked; a counter deposit refund cannot leave an unpayable balance. A quarantined return adds an unavailable unit, not an available one. One offline notice may be queued for a consented customer; an anonymous counter refund needs none.
- **Not yet:** the **Restock** disposition is selectable but not demonstrated by a test; rehearse **Quarantine** only. Return windows and refund rules are not set (finance decision).
- **Evidence:** `journeys.spec.ts`, `counter.spec.ts`; `tests/integration/commerce.test.ts`.

### UAT-14 — Access, audit and data protection

- **Who:** administrator, branch manager, engineer on duty.
- **UI:** create staff from the assignable-role list in the staff directory; deactivate an account; search audit events by event or entity ID.
- **Expected:** a deactivated person's existing session stops working, and reactivating the account does not restore that old session; a technician is redirected away from desk pages and cannot search customers; refund decisions, discounts, trade terms and cost are independently controlled; logs and queue signals carry request IDs, never contacts or tokens.
- **Eng only:** calling the API directly with the wrong role (denied) — `tests/integration/platform.test.ts`, `telemetry.test.ts`. Production requires per-user MFA, not configured for the rehearsal.
- **Evidence:** `staff-directory.spec.ts`, `service-desk.spec.ts`.

### UAT-15 — Reports and closing reconciliation

- **Who:** branch manager.
- **UI:** **Reports → Sales by channel**; **Reports → Payment review**, **Business date (Nairobi)**, **View closing**; search a **Payment ID or provider reference**, **Find payment**. **Download sales CSV (no cost data)**.
- **Expected:** unpaid and cancelled orders are not sales; captures and approved refunds reconcile by branch, currency and Nairobi date; an empty date shows _No tenders or approved refunds on this date_; a partial reference shows _No matching payment_. Overlapping attribution counts are not added together; margin needs `cost.read` and is never inferred from a missing cost.
- **Evidence:** `payment-review.spec.ts`, `trade.spec.ts`, `service-workload.spec.ts`; `tests/integration/payment-review.test.ts`.

## Offline notices and consent

On the customer record, **Record consent decision → Save decision** per channel. A consented service receipt notice appears in **Inbox → Review offline notices** as **Queued**. Withdrawing consent before processing gives **Suppressed / Consent withdrawn**; a new grant does not revive an old request. An exhausted request stays failed. A recorded receipt is not an external message: do not send it yourself or edit the database (`notices.spec.ts`).

## Daily closing (branch manager with engineer on duty)

1. **Payment review** for the business date: every tender and approved refund matches an order; search by reference, never by screenshot. Leave unmatched or late confirmations unresolved and report them.
2. Orders: no `Pending payment` order past its deadline remains; expired ones show cancelled with released stock.
3. **Reconciliation** for each rehearsal SKU: on hand, unavailable and reserved match movements and active holds.
4. Service: jobs ready for collection have settlement status recorded; nothing was handed over unpaid.
5. **Review offline notices:** no unexpected failures.
6. Record counts, differences and request IDs of any errors in the rehearsal log (synthetic data only). Sign out.

## When a step fails

1. Stop the affected activity; do not retry with a new sale, a new key or a manual status change.
2. Note the time, the screen, the `HI-`/`RCT-`/job reference and the request ID shown or logged. Do not copy private codes, contacts or tokens into notes or chat.
3. Inspect the order or job timeline. A retry must reuse the same idempotency key and payload; the UI does this for an identical resubmission.
4. Payment declined or callback rejected: check tracking and expiry; initiate a new test attempt. Never record a manual success.
5. Stock difference: trace actor, time, reason and source reference; correct only with a reasoned adjustment by `inventory.adjust`; never edit posted history.
6. Engineer on duty: check health, worker and logs; if data integrity is in doubt, pause intake and follow [rollback and recovery](#go--no-go-and-rollback).

## Handover to support

Before the rehearsal ends, the branch manager gives the engineer on duty and support lead:

- the commit and image under test, the rehearsal database name and the time window;
- open items: unpaid orders, unresolved payments, stock differences, jobs in progress, failed notices, with references only;
- who holds which role and which accounts must be deactivated afterwards;
- known limitations from this guide marked **Eng only** or **Not yet**.

Support works from references and request IDs only, uses the runbook for retries, and escalates financial or stock differences to the branch manager rather than correcting them.

## Sign-off sheet

Each responsible person signs only for what they personally saw on synthetic data. Record names in the private rehearsal record, not this repository.

| Scenario                    | Responsible person        | Observed outcome (yes / no / not rehearsed) | Notes / references |
| --------------------------- | ------------------------- | ------------------------------------------- | ------------------ |
| UAT-01 catalogue            | Branch manager            |                                             |                    |
| UAT-02..05 checkout/payment | Branch manager + engineer |                                             |                    |
| UAT-06 counter sale         | Cashier                   |                                             |                    |
| Trade sale                  | Branch manager            |                                             |                    |
| Simulated enquiry           | Support lead              |                                             |                    |
| UAT-07..08 stock            | Stock lead                |                                             |                    |
| UAT-09..12 service          | Service desk + technician |                                             |                    |
| UAT-13 refund/return        | Requester + approver      |                                             |                    |
| UAT-14 access/audit         | Administrator             |                                             |                    |
| UAT-15 reports/closing      | Branch manager            |                                             |                    |
| Opening, closing, handover  | Branch manager + engineer |                                             |                    |

## Go / no-go and rollback

A completed rehearsal is a training record. It is **not** a go-live decision. Go-live also requires every gate in [release gates](KNOWN_GAPS.md) and the conditions in the [runbook](RUNBOOK.md#pilot-operations) (approved catalogue and opening stock, merchant and policy decisions, TLS, secrets, MFA, backups, monitoring, staff training and business UAT), plus a named sponsor's approval.

- **Release:** deploy only the tested image from the [release package](../infra/release/README.md), after the authorized environment's approval. Migrations run once per environment before compatible apps start.
- **Rollback:** pause intake, stop the applications and restart the previous compatible image without migrating, as in the release guide. Never downgrade the database or reverse stock, consent or financial history.
- **Recovery:** follow the [PostgreSQL recovery drill](../infra/recovery/README.md) for backup, restore into another database and verification. A drill on synthetic data is not a client restore or an agreed RPO/RTO.
- **No-go:** any unreconciled tender or stock difference, a failed health check, a missing role separation or an unresolved gate. Keep intake paused and escalate.

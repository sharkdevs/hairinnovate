# One-branch pilot rehearsal and handover

Rehearse one branch from opening to closing. Record only what each role observes in the private sign-off sheet. This is training, **not** business acceptance or merchant policy. See [release gates](KNOWN_GAPS.md) for open decisions.

Use only **synthetic** accounts, stock and settlements in an isolated rehearsal database. The [separate catalogue preview](#catalogue-preview-review-only) is for inspection, not these transactions. Before entering service or checkout details, look for **Pilot test: use fictional details only.** Use a fictional name, Kenyan mobile number, description and address where requested. The pilot stores these details. It makes no real booking, takes no payment, dispatches nothing and sends no message.

**Contact the team** leads to **Contact & showrooms**. Its phone, WhatsApp and social links are real. Do not use them for rehearsal. Ask the pilot or training contact for help, never a showroom. Never send private codes.

## How to read the walkthroughs

| Mark        | Meaning                                                                                                                                                                                                               |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **UI**      | An ordinary pilot action that a trained person with the named role performs in the storefront or staff ERP.                                                                                                           |
| **Local**   | A command the engineer on duty runs on the rehearsal machine. Synthetic only.                                                                                                                                         |
| **Eng**     | Engineer-run evidence that staff do not reproduce by hand: signed or duplicate callbacks, wrong amount or currency, concurrent stock races, direct API calls with the wrong role. Read the named test result instead. |
| **Not yet** | The screen or rule exists, but no current test demonstrates the walkthrough. Observe it only as exploratory and record it as unproven.                                                                                |

Browser scenarios (`tests/e2e`) and database scenarios (`tests/integration`) describe expected outcomes, not passes. For each rehearsal, match the exact revision under test to the [status log](IMPLEMENTATION_STATUS.md). Cite only results recorded for that revision and device. Mark unobserved steps **not rehearsed**.

## Catalogue preview (review only)

**Before review:** have the operator confirm the data source and snapshot date for the separate local preview. Check that the dated preview notice and the assortment on screen both match that source. **Stop if any check is missing or disagrees.** A banner alone is not proof; a synthetic catalogue notice belongs to training.

The supplied figures describe dated test stock, **not current availability at any branch**. They are not approved opening balances or a promise of supply.

1. **Shopper:** browse, search and compare the pictures, options and displayed prices with the selected product. Stop before **Add to cart**. Do not submit a request, contact a showroom or place an order.
2. **Manager:** inspect **Catalogue** without saving. Sample products should be unpublished drafts with inactive options, no sellable stock and no storefront listing. Record discrepancies privately; do not publish, receive, adjust, sell or re-import anything.
3. **Engineer:** keep source files and review notes private. Do not seed the preview or copy its data into training. Switch back to the isolated synthetic database and a fresh browser session before [preparing the rehearsal](#preparing-the-rehearsal-engineer-on-duty). Preview observations do not count as UAT sign-off.

## Roles and permissions

The ERP shows only menus a person may use, but the API re-checks each permission on every request (`apps/api/src/auth/roles.ts`). Pilot staff accounts are individual; never share one to work around a missing permission.

| Pilot responsibility    | ERP role        | What the role can do in this rehearsal                                                                                                                                         |
| ----------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Administrator           | `admin`         | Everything a manager can, plus **Staff access** (`users.manage`)                                                                                                               |
| Branch manager          | `manager`       | Catalogue and prices, fulfilment and refund requests (`orders.manage`), refund decisions (`payments.refund`), discounts, **Trade**, reports, **Audit**, services, inbox, stock |
| Cashier                 | `cashier`       | **Point of sale** retail sales and balance tenders, order lookup and receipts (`orders.read`); no discount, trade, fulfilment or refund                                        |
| Sales associate         | `sales`         | Counter sales, order lookup, customers, catalogue and stock reads; no fulfilment or refund                                                                                     |
| Stock lead              | `inventory`     | **Inventory**: direct receipts, adjustments, counts and transfers; no **Procurement** or audit links                                                                           |
| Purchasing              | `procurement`   | **Procurement**: purchase orders and receipts against them; can read costs                                                                                                     |
| Service desk            | `reception`     | Service intake and management, customers, consent, inbox                                                                                                                       |
| Technician              | `technician`    | **My jobs**: only assigned service work                                                                                                                                        |
| Customer support        | `support`       | **Inbox**, simulated enquiries, customers; sees linked order references but cannot open order detail (needs `orders.read`)                                                     |
| Engineer on duty        | none            | Prepares the rehearsal, runs local commands, reads test evidence, owns release and recovery checks                                                                             |
| Shopper and trade buyer | storefront only | Guest checkout needs no account. Trade needs a verified synthetic buyer sign-in and separate branch approval.                                                                  |

The engineer arranges private sign-in for each role. Never put credentials in documents, chat or screenshots. Each privileged staging or production account needs its own MFA key; local rehearsal does not exercise that control.

## Preparing the rehearsal (engineer on duty)

1. Follow the [local setup](../README.md) with an isolated rehearsal database, never a shared or client database. Start PostgreSQL first (Docker or `pnpm db:local`, not both), then run `pnpm db:migrate`, `pnpm db:seed` and `pnpm dev`.
   - **On a fresh database** the seed creates `Demo Nairobi` with `Demo shop` and `Demo storeroom`, staff roles and accounts, a branch-linked **Synthetic shopper** login, four published synthetic options with opening stock at `Demo shop` and two demo service types.
   - **Not seeded:** trade accounts or approvals, suppliers, purchase orders, research leads and consents. Reseeding does not reset passwords or replenish sold units.
2. Confirm `http://127.0.0.1:4100/api/v1/health`, the storefront and the ERP sign-in page load. Optionally run the [local availability probe](../infra/observability/README.md); it is a point-in-time loopback sample, not monitoring or a signed-in check.
3. Leave `COMMERCE_TEST_DELIVERY_FEE_KES` unset for the standard rehearsal: only **Pickup** is offered. Review **Delivery** only in the separate synthetic browser scenario with a configured test fee. Neither choice arranges real fulfilment.
4. If UAT-01 uses research drafts, load only **synthetic** research leads prepared for the rehearsal. Do not run `pnpm db:research` with the private source dossier in a training environment.
5. **Prepare the buyer privately.** Verify the branch-linked **Synthetic shopper** at **Test account sign-in** (`/account`). Use only the provided test login, never personal credentials. If unavailable, mark trade **not rehearsed**. **Shop as a guest** is for retail only.
6. Before **Add to cart** or a counter sale, check that the chosen synthetic option shows units available at `Demo shop`; if it shows **Unavailable**, receive synthetic stock first (UAT-07).
7. Record the commit and start time. Note opening stock by SKU and location and opening tender totals by method and currency. Use **Record goods receipt** (UAT-07) for additional deliveries, not database edits.

The worker checks for overdue holds and processes queued offline notices about every 10 seconds. An unpaid order's hold lasts 15 minutes by default (`COMMERCE_HOLD_MINUTES`, 1–60). Allow for both before judging an expiry or notice step.

## Daily opening (branch manager)

1. Sign in with your own branch account. Check the dashboard name; choose the stock location per sale, receipt or adjustment. With a keyboard, activate **Skip to content**; the next Tab should reach the page controls, not repeat navigation.
2. **Orders → Order register:** choose **Order status** → **Pending payment** → **Find reference**. Page through results; repeat for orders awaiting fulfilment. A full `HI-…` or `RCT-…` in **Order or receipt reference** narrows that status. On **No matching order**, **Clear filters**: expect a blank reference, **All statuses** and the first page. Try the reference alone.
   - Match **Hold ends** on the row to **Stock hold ends** on the pending order (Nairobi), even before payment starts. Never ask for a shopper's code or estimate a missing deadline.
   - In **Order summary**, check SKU lines against **Items subtotal**, **Discount**, the pickup, delivery or fulfilment fee and **Tax** if recorded. Reconcile **Total**, **Paid**, **Refunded**, **Balance** and **Payment status**.
3. **Services:** follow due and overdue counts; note jobs on hold or awaiting approval. **Clear search** empties the job search and restores **Any due date** but keeps the applied **Show** status. Select **All jobs** and **Apply filters** to include closed jobs.
4. **Inventory:** filter by SKU and location, select **Low stock only (balances)** and **Apply filters**. Page through results. **Clear filters** empties the SKU, restores **All branch locations** and unticks low stock. Reapply the pilot location for **Reconciliation**.
5. **Inbox → Review offline notices:** note failed or suppressed items.
6. Ask the engineer on duty to confirm health and that the worker is running. A running worker is not proof of work: the check is that yesterday's overdue holds were released (see closing).

Do not start if health fails, the location is wrong or reconciliation shows an unexplained difference. Log a defect and escalate.

## Acceptance walkthroughs

### UAT-01 — Catalogue and publication

- **Who:** branch manager; shopper.
- **UI — manager:** **Catalogue → Research review**. Search for a prepared synthetic lead. On **No research found**, **Show all leads** clears the search and resets **Lead type** to **All leads**. **Review draft** opens unpublished with a blank **Retail price**. Replace name, URL slug and description with rehearsal copy. Check category, unique SKU and positive price; tick **Active option** and **Published in the storefront** → **Save product**.
- **Correction drill:** **Catalogue → New product**. Fill the details, tick **Published in the storefront**, **Add a variant** and give both rows unique SKUs and prices. Leave one inactive. Try `Length 18 in` in the active option's **Attributes** and **Create product**. Tab from the error to correct it to `Length: 18 in`. Check positive retail price, HTTPS and alternative text for any image, and SKU/slug conflicts. Other entries and ticks should remain. Save and verify only the active option is public.
- **UI — shopper:** **Help & FAQs** or **Read the shopping guide** opens **Shopping guide & FAQs**. Read **Pickup & delivery** and **Pilot data, returns & terms**. On the home page, try **Find your length** if shown. The illustration estimates where straight hair falls; curls and waves can look shorter. Choose a length and follow an in-stock option, or **Browse every length in the catalogue** for the full list.
- **UI — compare options:** browse by texture. For in-stock results, **From** is the lowest available price for that selection, not the price of every option. Use **Search products** for an exact synthetic SKU. Try two lengths with the same texture. For both the guide and exact search, open the link and check **Product options → Selected option** against the advertised attributes, price and availability. Check the exact SKU carries through to **Cart**, even when another length costs less.
- **Old category link:** on **This category is unavailable**, choose another category and **Search**, or **clear the category filter** to keep the search and texture and restart on page one. **No matching products** means a valid search found nothing; **Clear filters** resets the whole search.
- **Expected:** a published option without stock shows **Unavailable** and cannot be added. Unpublished or archived products stay out of search and detail. If an exact link reports _The shared option has changed_ or the option is no longer available, stop and review the choices. No substitute should be selected. Check the current price again in **Cart**; the cart can reprice without a separate warning.
- **Evidence:** `catalogue-review.spec.ts`, `design.spec.ts`, `surfaces.spec.ts`; `tests/integration/platform.test.ts`, `catalogue.test.ts`; `tests/unit/catalogue-filters.test.ts`, `variant-share.test.ts` for guide and selection rules.
- **Verify before sign-off:** a synthetic unpublished draft is absent from search; no cost or research evidence reaches the shopper.

### UAT-02..05 — Retail cart, checkout, test payment and tracking

- **Who:** shopper; engineer on duty (simulator); branch manager (fulfilment, `orders.manage`).
- **UI — adding:** **Add to cart** keeps you on the same page and scroll position. The button briefly shows **Added** with a tick; pressing it again adds the same option again (one piece from a card, the quantity shown on a product page). On a product page the chosen option and quantity stay selected after adding. Check that _Added … to your cart._ names the chosen option and that the header **Cart** count rises by the number of pieces added. Open the cart with **View cart** or the header **Cart** when you have finished. On **Home** and **Shop**, a card's **Add to cart** adds the option the card shows. For a product with several options, choose one under **Option** first and check the price and stock beside it; after adding, the card still shows that option.
- **UI — cart:** **Add to cart** does not reserve stock. In **Cart**, check the SKU, option, unit price, quantity and line total against **Order summary → Subtotal**. The limit is **1,000 per option** including units already in the cart. Adding 601 to 400 leaves 400. Stock may be lower. Use **Quantity → Update quantity** or **Change to …** when offered. To switch to another option of the same product, choose it under **Option**, check its price and stock, then **Change option**. A sold-out or short option is refused and the line keeps its original option, which the list and its price and stock show again; a change made meanwhile in another window is never overwritten. Use **Remove** to delete a line, or **Remove unavailable item** if it is no longer sold. Resolve highlighted items before continuing.
- **UI — one-page checkout:** **Continue to checkout** → **Contact details** (fictional **Full name** and **Phone number**) → **Pickup or delivery**. **Pickup** is selected initially. Check the options under **Your selection**: **Items subtotal** plus **Pickup fee** should equal **Order total**. Use **Edit cart** for corrections.
- **Eng — configured delivery:** switch to **Delivery** and enter a fictional **Delivery address**. Check that the summary shows **Delivery fee** instead of **Pickup fee** and updates the running total before confirmation. Without a configured test fee, expect pickup only.
- **UI — submit:** in **Review and confirm**, check the details, tick confirmation and choose **Place test order** once. _Check the highlighted details. This attempt wasn’t sent._ means correct the linked fields, not that an earlier attempt failed. Only if the shop confirms _Nothing was ordered_ after a price, stock or terms change, choose **Review updated cart** and review again. For an uncertain result, follow [missing checkout confirmation](#missing-checkout-confirmation-retail-or-trade).
- **Expected after placing:** in **Order details**, note the `HI-…` reference and select **Show private access code**. Keep both private. Expect **Pending payment** with the hold deadline in Nairobi time; units reserved (available falls, on hand does not); payment received **KES 0.00**, balance due equals the total.
- **UI — private tracking:** in a fresh shopper session, **Order updates** → **Track your order** (`/track`) → **Order reference**, **Private access code**, **Look up order**. A wrong code shows no details. While unpaid with an active hold, choose **Initiate test payment** once.
- **Local — engineer:** for a pending attempt, run `pnpm payment:simulate ORDER_REFERENCE fail` (replace the placeholder with the public `HI-…` only). Use `succeed` for the next initiated attempt. Only `APP_ENV=local`, loopback `hair_local` and the local API; never `hair_test`, staging or production.
- **UI — shopper:** use **Refresh status** after each response. Leave a separate unpaid order to lapse.
  - **Pending** or unclear result: wait and **Refresh status**, never initiate again while unresolved. Pending is not payment.
  - **Failed:** start a fresh attempt only if **Initiate test payment** returns and the hold is still open.
  - **Stock hold ended:** no payment action, even before the worker runs. Refresh until resolved. On **Cancelled**, verify stock release and no sale; only then start a new order if wanted.
  - **Succeeded:** order **Confirmed**, received equals total, balance **KES 0.00**; reserved units become sold units once.
- **UI — fulfilment (manager or admin):** open the order, tick **I confirm the status change.**, **Update order**: **Processing → Ready for pickup → Completed**. Cashier, sales and support accounts have no fulfilment control.
- **Eng only:** simulate lost responses, competing tabs, last-unit races, wrong amount/currency and signed duplicate or late callbacks. Expect no double order, hold or capture; late success goes to review (UAT-15). Delivery through **Ready for dispatch → Shipped → Completed** stays browser-test only.
- **Evidence:** `journeys.spec.ts`, `cart-revision.spec.ts`, `checkout-lost-response.spec.ts`, `payment-recovery.spec.ts`, `payment-replay.spec.ts`, `bag-delivery.spec.ts`, `bag-quantity-limit.spec.ts`; `tests/integration/bag.test.ts`, `commerce.test.ts`, `cross-channel-stock.test.ts`.
- **Verify before sign-off:** after a failed then successful attempt there is exactly one paid order; on hand fell by the units sold and reserved returned to its earlier value; tracking never shows another customer's order or the delivery address.
- **UI — signed-in retail buyer (synthetic accounts only):** sign in via **Account** with a pre-issued synthetic account (there is no sign-up) → **Add to cart** → **View cart** → **Continue to checkout**. **Contact details** shows the account's name and phone (_Signed in for retail checkout._, **Review account**) instead of the form. Place a pickup order, then open **Account → Your orders**: it lists that order in KSh. A guest order with the same phone does not appear. **Order again** adds the same options to the cart at today's retail prices, subject to stock. It keeps other cart lines and never doubles a quantity already there. For a lost reply, use **Check a signed-in order** in the submitted cart.
- **UI — account details:** **Account → Details and marketing preferences**. **Full name** → **Save name** changes the name for future orders only; earlier orders and the sign-in phone stay the same. Under **Marketing preferences**, choose **Allow** or **Decline** separately for SMS, WhatsApp and Email, then **Save … choice**. _No choice recorded_ means no permission. Nothing is sent, and order updates are unaffected. The API accepts these forms only for a synthetic test or local database, never the dated catalogue preview.
- **Signing out:** after **Sign out of customer account** or a switch to another account, an old tab can neither pay for a remembered order nor close it. This holds even if a guest reopens the same reference by code. **Track your order** with the reference and private code still works.

#### Missing checkout confirmation (retail or trade)

1. **Result unknown:** check **Track your order** first if you have the reference and private code. Only if prompted, repeat the unchanged submission once on the original form with the same cart. If an earlier attempt cannot be verified, open **Cart** to check its status. Do not edit it or start another cart to recover this order.
2. **Already sent to checkout:** the cart is read-only. Choose **Check with the same details** (retail: original name and phone) or **Check a trade order** (same signed-in buyer). If checkout instead shows **Find your order**, choose **Check your order**. The check opens in place without new totals or a purchase button.
3. Match the original pickup or delivery choice and any address. Confirm and choose **Show my order**. This retrieves the existing order, never places another. Correct a typo once. Changed prices or options can prevent a match even with correct details; after a second mismatch the form closes.
4. **Stop if the cart changed or disappeared, the original fulfilment is unavailable or the check fails.** A stale check or **Start a new cart** in an old tab must leave a replacement cart untouched. Check the other tab or tracking, then ask the pilot operator if unresolved. A missing match is not proof that no order exists.
5. **Old tab:** after a newer cart or order opens on the device, an old tab's cart edit, **Initiate test payment** or **Close order on this device** stops and changes nothing. Use the current cart, or **Refresh status** and check the `HI-…` reference before paying (`bag-quantity-limit.spec.ts`).

### UAT-06 — Counter (assisted) retail sale with partial payment

- **Who:** cashier or sales (sale and balance); branch manager (discount, `discount.apply`).
- **UI — build the basket:** **Point of sale** → **Stock location** → **Find item by name or SKU** → **Find items**. Choose **Product option** and **Quantity**. Select a synthetic customer or leave blank for guest. Enter test cash, search a second SKU, **Add sale line** and choose that option. Try a no-match search, then **Clear search**. Both lines, quantities, location, customer, channel, discount and tender should remain. Searching does not sell or reserve.
- **UI — check the quote:** compare each price, available units and line total. Only a manager/admin sees **Sale channel** and **Apply a discount**; enter a reason if discounting. Example: 2 × KES 50.25 plus KES 30.10, less KES 3.25 = KES 127.35. KES 50.00 cash leaves **Balance after tender** KES 77.35. Without the discount, expect KES 80.60 outstanding.
- **UI — post once:** insufficient stock disables **Record sale**. Confirm the final quote and **Record sale**. For a later collection on a partially paid POS order, use **Balance payment → Additional cash tender**, confirm and **Record payment**.
- **Verify:** **View receipt** shows both SKUs, **Initial tender** and **Balance at issue**. **Print receipt** prints only the original; clear **Headers and footers** in the print dialog so the browser does not add the page address with its internal order ID. Stock falls once at the selling location. Later payments reduce only the balance, to zero at full settlement.
- **Evidence:** `counter-search.spec.ts`, `counter.spec.ts`, `counter-recovery.spec.ts`, `counter-receipt.spec.ts`, `crm-history.spec.ts`; `tests/integration/counter.test.ts`, `commerce.test.ts`.

#### Missing counter reply: sale or balance payment?

If a sale or payment is unconfirmed or already recorded, **keep the original tab open. Do not reload, take more cash or use another form for the same payment.** Check **Orders** in a separate tab. If the original form is lost or the match is uncertain, stop and escalate. Only the cashier who opened the form, still signed in at the same branch, can safely repeat it.

**Record sale — initial sale.** Clear filters and check newest first. Match time, items and total, then **View receipt** to verify the receipt number and initial tender.

- **The register could not confirm this sale:** the register keeps the location, items, quantities, customer, channel, discount, reason and tender but clears confirmation. If found, use the receipt. Only if the sale is absent, confirm again on the unchanged original form and choose **Record sale**.
- **Sale already recorded:** changed details were not saved. Only to reopen that sale here, restore the exact original details, confirm again and choose **Record sale**. Reload only for a different sale.
- **Sale not recorded:** **Refresh quote** and review pricing, stock and tender before confirming.

**Record payment — later collection.** Open the same order and compare **Payments** with **View receipt → Since issue**. For example, one KES 30.00 payment against KES 77.00 at issue gives **Later payments** KES 30.00 and **Current balance** KES 47.00. The printed receipt still shows KES 77.00 due at issue.

- **The register could not confirm this payment:** if the payment is present, stop. Only if absent, re-enter the amount exactly as first entered on the original form, tick **I confirm this test cash tender.** and choose **Record payment** again. Verify one entry for that collection.
- **A payment was already recorded from this form:** the changed amount was rejected, not the original payment. For a genuinely new collection only, reload the order, check the remaining balance and use the fresh, unticked form.
- **This payment was not recorded:** reload the order and check **Payments** and **Balance** before proceeding. A missing reply alone does not mean this.

**Shift change — _opened under a different staff sign-in or branch_.** This attempt was not sent. An earlier attempt by the previous cashier may already have been recorded. Never continue that form or collect or re-enter the same payment. In a separate tab, reconcile **Orders** and the order's **Payments** and **View receipt → Since issue**. Escalate anything unclear to the branch manager. Reload for a fresh form only for a clearly new transaction under your own sign-in (`register-shift.spec.ts`).

### Approved wholesale (trade) sale

- **Who:** branch manager (terms, `trade.manage`); trade buyer; manager or admin at the counter.
- **Before:** complete [buyer preparation](#preparing-the-rehearsal-engineer-on-duty). In **Trade**, search accounts by business or contact. If the buyer already has an account, verify the branch list and status; do not create a duplicate.
- **UI — new account:** **Base prices** → enter the list name. Type the product name or SKU under **Search SKUs by name or code** and choose **Find SKUs**; the variant chooser then names the matching options, while unsearched it names only the first products by name. Choose the variant, enter the trade unit price and SKU minimum → **Create base price list**. Under **Branch price lists**, choose that list and minimum → **Assign branch price list**. Find the prepared **Customer** by name or phone, enter the synthetic business name, choose the branch list and **Create trade account**.
- **After each save:** the page shows only the record just saved, with a status notice naming it and the next step, for example _Base list “…” saved. Choose it under Branch price lists to set its minimum order._ That record is offered in the next chooser but not preselected, even if many lists share a similar or the same name. **Show all trade records**, a search or paging returns to ordinary browsing, where choosers show the first 20 by name; search for older records. _The record you saved is no longer available to this branch._ means check **Show all trade records** before saving again.
- **UI — approval:** open the correct account, check the terms, select **Approved** under **Account status**, confirm the change and **Save account status**. Proceed only with an approved rehearsal account.
- **UI — buyer:** sign in via **Account** → **Add to cart** → **View cart** → **Review approved trade pricing**. The buyer's minimum per option is the higher of the SKU and branch minimums. Example: at KES 25.00 with minimum 2, one unit shows **Trade quote not available**. With stock, **Change to 2** → **Trade quote** for KES 50.00. Check **Pickup or delivery** and the running **Order total** for the signed-in buyer. **Review and confirm** → **Place test trade order**, then follow the payment steps above.
- **Eng — lost trade reply (`trade.spec.ts`):** use **Edit cart** to inspect the submitted cart, then [check a trade order](#missing-checkout-confirmation-retail-or-trade) with the same approved buyer and **Pickup**. Expect the original `HI-…` and KES 50.00 on tracking, one two-unit hold and no payment until separately initiated.
- **Correction drill:** eligible lines keep their prices. With no approved price or too little stock for the minimum, remove the line or choose retail separately. A minimum of 1,000 is possible online with enough stock; above 1,000, expect **Remove** and **Contact the team**, not a quantity increase.
- **UI — counter:** manager/admin chooses **Sale channel** → **Trade (approved account only)** and an **Approved trade customer**. Meet the minimum and tender the full approved price. No discount or credit; partial tender disables **Record sale**.
- **Verify before sign-off:** other buyers and retail shoppers cannot see this buyer's terms. Count each settled trade sale once under **Sales by channel**.
- **Evidence:** `trade.spec.ts`, `bag-quantity-limit.spec.ts`, `counter.spec.ts`; `tests/integration/operations.test.ts`, `bag.test.ts`.

### Simulated WhatsApp enquiry linked to a shopper order

- **Who:** customer support (enquiry, link); synthetic shopper; manager (opening the order).
- **UI:** **Inbox → Simulate WhatsApp enquiry**: **Test event ID**, **Synthetic phone number**, **Enquiry text**, **Record simulated enquiry**. On the contact record, assign it under **Team member** → **Assign record** (a staff member, not the customer). When the conversation is linked to a customer, **View customer profile** opens that customer for staff with profile access.
- **UI — support:** **Public product link** → **Product name or SKU** → **Search shop** → **In-stock retail option**. Check SKU, attributes and price. **Copy product link** or select **Public shop link** manually. Nothing is sent or reserved.
- **Local — engineer:** if links are unavailable, check `APP_ENV=local` and a loopback `STOREFRONT_URL` without path or query. ERP development can take these from the root environment file; explicit shell or ERP settings take precedence. Never substitute a live shop.
- **UI — shopper:** paste the link into a separate shopper session on the same machine. Never send it. Verify the selected option and current price; stop and recheck any changed option. Choose **Add to cart**, then **View cart**, place a pickup order using the enquiry's synthetic phone and note the `HI-…` reference.
- **UI (support):** reload the record; under **Order attribution**, optionally **Search orders** by reference; pick it in **Related customer order**, add **Campaign (optional)**, **Link order**.
- **Verify before sign-off:** a conflicting repeat event ID is rejected; one enquiry remains. The matching order is linked once, without changing payment or consent. Support sees the reference; a manager with `orders.read` opens the order and checks attribution. Never add attribution counts to sales.
- **Evidence:** `whatsapp-intake.spec.ts`, `trade.spec.ts` (manual channel), `crm-history.spec.ts`.

### UAT-07..08 — Receiving, adjustments, transfers, counts and holds

- **Who:** purchasing or manager (purchase orders and their receipts in **Procurement**, `procurement.manage`); stock lead (purchase-order and direct receipts, adjustments, counts and transfers in **Inventory**, `inventory.receive`, without cost); branch manager to review. A stock lead cannot open **Procurement**. Detail: [stockroom guide](STOCKROOM.md).
- **Prepare:** purchasing or a manager uses **Procurement → Suppliers → Add supplier** if needed. For the purchase-order example, **Create purchase order** for five units of a synthetic SKU with no existing stock at the receiving location. Record each delivery by **one** route only.
- **UI — purchase-order delivery:** a stock lead uses **Inventory → Record goods receipt** and sees no cost field; purchasing or a manager can use the same form in **Procurement**, which also offers **Unit cost (optional)** (`cost.read`). Select the order in **Purchase order (optional)**; each choice shows its outstanding units. Match **Supplier**, **Receiving location** and **Variant**; enter **Delivery reference** and accepted, damaged and short units; **Post receipt**. A receipt posted against the order keeps the order's unit cost, visible only to staff with `cost.read`.
- **UI — separate non-PO delivery (stock lead):** in the same form choose **None** under **Purchase order (optional)**; **Post receipt** creates a **Direct receipt** (`counter.spec.ts`). Do not use **None** for an outstanding purchase order.
- **Expected for the five-unit order:** 3 accepted, 1 damaged, 1 short → 4 on hand, 1 unavailable, 3 available; purchase order **Partially received**. Short units never enter stock.
- **UI — damaged unit (stock lead):** **Adjust stock**, **Stock affected** = unavailable, −1 with a reason, **Record adjustment** → 3 on hand, 0 unavailable, 3 available. Only a manager or admin (`audit.read`) sees **View audit event** on the movement.
- **UI — threshold:** **Edit reorder threshold** → set 3, enter a reason → **Save threshold**. With 3 available, expect **Low stock**.
- **UI — transfer (stock lead):** use a separate SKU with 6 sellable units in **Demo shop**, none in **Demo storeroom**, no holds or damage. **Transfer stock** → choose variant, source shop, destination storeroom, 2 units and a reason → **Post transfer**. Check **Transfer out** −2 and **Transfer in** +2 with the same reason. Balances are 4 and 2; total remains 6.
- **UI — stale count:** **Record a stock count** → open the storeroom row showing 2 on hand. Enter 1 and a reason. In another tab transfer 1 more from shop to storeroom. On the old form choose **Post count**: expect a conflict, no count movement and balances 3 and 3.
- **UI — recount:** reload, reopen the row showing 3 and count again. For a simulated physical count of 1, give a fresh reason and **Post count**. Verify one **Count** movement of −2, expected 3, counted 1. Shop stays at 3; storeroom ends at 1.
- **Verify before sign-off:** page through **Reconciliation**. Match movements to on hand and unavailable, and active holds to reserved. Available = on hand − reserved − unavailable. Check actor, Nairobi time and reason. Expired unpaid holds should release after the worker pass without a sale.
- **Evidence:** `stock-movements.spec.ts`, `stockroom.spec.ts`, `tests/integration/inventory.test.ts`; **Eng** checks the packaged worker via the [release smoke](../infra/release/README.md).

### UAT-09..12 — Service jobs

- **Who:** service desk or manager (intake, assignment, quote, settlement); technician; customer.
- **UI — choose before entering details:** in **Services → What do you need?**, choose **Order a custom wig** if offered. Under **Make a request**, check the preselected **Service** and read **What to tell the team**. If it is wrong, use **Clear choice** or select the correct offered service directly. An indicative price is not a quote, and choosing a need does not submit a request.
- **UI — customer:** check **Demo custom wig consultation**, choose a **Branch** and enter a fictional description and name. Try **Submit service request** with no preference and an invalid phone. Follow the error links to enter at least one preference in **Custom wig specification** and correct the phone; other entries should remain. **Request received** is not a booking or job. Give the pilot operator the `REQ-…` reference and the fictional number entered. These cannot open a job card.
- **UI — service desk:** find the request in **Service requests** → **Record intake**. Check specification, item, phone, condition, instructions and expected collector → **Create job and issue receipt**. Only now does the customer get a `JOB-…` number and private service code. **Reveal private code** is available only at issue; a repeat intake must not issue another.
- **UI — assignment and quote:** **Assign technician → Save assignment**. Record any physical change of holder separately under **Transfer custody** with a reason. **Update work stage** to assessment. **Issue a quote revision** with specification, scope, lines, due time and optional deposit → **Issue quote**. Correct a deposit above the total in place; line entries should remain.
- **UI — change drill:** **Services → Check a job** opens **Service updates** (`/services/status`). Enter the job number and **Private service code** → **Open job card**. Leave revision 1 open. At the desk, revise texture, lace, scope and price; issue revision 2. Check _Specification changed from revision 1: Texture, Lace preference_. The old approval attempt must be refused. In **My jobs**, expect **Assigned to you** but _No approved revision is current_. Wait.
- **UI — fresh approval:** customer reloads **Current quote**, checks specification, lines, total, deposit and due time → **Your decision → Approve quote** → confirm → **Record decision**. The desk still names the technician and retains revision 1. Reopen the workshop card: **Assigned to you** remains; **Approved work instructions** now show revision 2 without prices.
- **UI — two cards on one device:** a device keeps one job open at a time. After another tab opens a different job, an older card's **Record decision** or **Close job on this device** changes nothing and says the job is no longer open on this device. This is not a revised quote. Refresh, check the `JOB-…` number and act only on the card that shows the job you mean (`service-card-tabs.spec.ts`).
- **UI — technician:** move the assigned job to **In progress** → **Issue materials**, choose material, location, quantity and reference → **Post material movement**. Have the stock lead verify the deduction. Move to **Quality check** → **Record quality check** → outcome and notes → **Record check**. **Needs rework** returns to work; **Pass** makes the job **Ready for collection**.
- **UI — service desk:** **Record test settlement** with a synthetic reference. Match **Recorded payments** to **Approved total**. **Verify and hand over**: collector name, customer's private code, **Collector acknowledgement**, confirm in-person verification → **Complete handover**.
- **Verify before sign-off:** check custody history, stock movements and inspection. An unpaid balance, wrong collector or wrong code blocks handover. Expect **Completed** only after full settlement and verified collection.
- **UI — collection receipt (service desk or manager):** on the completed job card, **Collected → View collection receipt** → **Print receipt**. In the browser's print dialog, open **More settings** and clear **Headers and footers**. Otherwise the browser adds the page address, which contains an internal job ID, plus its own date and title. The receipt lists the approved specification, quote lines and total, the test settlements, and the collector with the handover time. It never shows the private code, contact details or payment references. A job that is not completed, not fully settled or not verified shows _No collection receipt yet_. A technician cannot open it, and staff of another branch see **Page not found**. Reprints are identical.
- **Service types (manager):** after an add, rename, retire or reactivate, the page opens that service under **Selected service** and states whether it is offered on the public request form. **Back to all services** returns to the list, and **Find service types** searches by name.
- **Not yet:** `PHOTO` is a consent channel, not a rehearsed photo workflow. Do not take or store photos.
- **Evidence:** `service-request.spec.ts`, `service-revision.spec.ts`, `service-desk.spec.ts`, `service-receipt.spec.ts`, `service-collection.spec.ts`, `service-card-tabs.spec.ts`, `service-workload.spec.ts`, `journeys.spec.ts`; `tests/integration/service-revision.test.ts`, `service-desk.test.ts`, `service-collection.test.ts`.

### UAT-13 — Return and refund

- **Who:** requester with `orders.manage` (manager or admin); a **different** person with `payments.refund` (manager or admin) decides. Cashier, sales and support cannot request or decide.
- **UI — request:** choose a fully settled, completed synthetic sale. On its captured tender, **Request a test refund** → amount and reason → **Return item (optional)**, quantity, condition and **Stock disposition** → **Quarantine**. Confirm and **Submit for approval**. Check that no refund or stock movement posts while awaiting review.
- **UI — decision:** another manager or admin chooses **Refund decision** (**Approve test refund** or **Reject request**), **Decision reason**, confirms the original tender and disposition, **Record decision**. The requester never sees the decision form, and the API rejects a self-approval (_An independent approver is required_).
- **UI — verify quarantine:** for one approved unit, find **Return damaged** in **Inventory**. On hand and unavailable each rise by 1; available is unchanged. Match **Refunded** to the original tender and approved amount once. Paid stays at the original capture; no new balance is due. Rejection changes neither stock nor refunded amount.
- **Eng — compare outcomes:** `counter.spec.ts` covers **Quarantine** in the browser. The integrated `tests/integration/commerce.test.ts` scenario (`c7a5322`) compares all three: **Restock** adds 1 on hand and 1 available; **Discard** adds no units or movement. Check one reversal per approval even on replay. This is not browser sign-off for all three.
- **Limits:** pending and approved requests count against captured funds and units sold. No outstanding balance; partial refunds require completed fulfilment. Return windows and live refund policy need finance approval.

### UAT-14 — Access, audit and data protection

- **Who:** administrator; branch manager; engineer on duty.
- **UI:** **Staff access** (admin only): create staff from the assignable roles, deactivate an account. **Audit** (manager or admin): search by event or entity ID.
- **UI — role correction (admin):** in **Staff access**, for a colleague in your branch with one ordinary role, choose **New role**, tick _Confirm changing … role from …_ and **Change role**. Their open sessions end, the next sign-in has the new role, and **Audit** records the change with you as the actor. Your own account, multi-role accounts and roles with elevated permissions cannot be changed here. _This person’s role changed after the page loaded._ means reload and check their current role.
- **Shared desk ([D11](DECISIONS.md)) — two different safeguards:**
  - _Revoking access_ is a deliberate administrator change to a person. **Disable sign-in** ends all of that person's open sessions, and they cannot sign in until re-enabled. A role correction also ends their sessions; the next sign-in uses the new role.
  - _Refusing a form left open by the previous colleague_ changes no account and ends no session; it stops only that form. When another person signs in at the same browser, a form opened under the earlier sign-in records nothing and says it was _opened under a different staff sign-in or branch_. This covers staff creation, role correction, enabling or disabling sign-in, goods receipts, consent decisions, test settlements and handovers, as well as the register and balance payments. Reload, check the latest record, and act under your own sign-in only if it is still needed.
  - The administrator journey recording films revoking access and correcting a role. The refusal of a left-open form is paired shift-change evidence from `staff-directory.spec.ts` (a second administrator at the same browser) and `shift-change.spec.ts`, not a filmed step.
- **Expected:** a deactivated person's existing session stops working, and reactivation does not restore it; a technician is redirected away from desk pages and cannot search customers; fulfilment, refund decisions, discounts, trade terms and cost are separate permissions; logs and queue signals carry request IDs, never contacts or tokens.
- **Eng only:** direct API calls with the wrong role are denied (`tests/integration/platform.test.ts`, `telemetry.test.ts`). Per-user MFA is a staging and production requirement, not rehearsed locally.
- **Evidence:** `staff-directory.spec.ts`, `shift-change.spec.ts`, `service-desk.spec.ts`; `tests/integration/platform.test.ts`.

### UAT-15 — Reports and closing reconciliation

- **Who:** branch manager. **Sales reports** need `reports.read`; **Payment review** also needs `orders.read`.
- **UI — order creation date:** **Reports → Sales reports**. Set **From (Nairobi, inclusive)** and **To (Nairobi, inclusive)** to the same day → **View report**. Invalid, reversed or over-366-day ranges have no download; correct the dates first. **Sales by channel** excludes pending and cancelled orders. Keyboard: after **View report**, Tab reaches the labelled **Sales by channel** results; on a phone, the arrow keys scroll the hidden columns into view.
- **UI — download:** choose **Download sales CSV (no cost data)**. Open `sales-report.csv` on the rehearsal machine only. Match each currency/channel row to orders, gross, paid, refunded, net sales (gross − refunds), collected (paid − refunds), balance and exceptions. Even with **Include restricted cost and margin** (`cost.read`) selected, expect no cost, margin, customer details or private references in the file. **Not available** is not zero.
- **UI — transaction date:** **Reports → Payment review → Daily closing** → **Business date (Nairobi)** → **View closing**. Compare cash recorded, test payments confirmed and refunds approved on that date by method and currency. An order created yesterday and paid today belongs to yesterday's sales and today's closing. Do not force the two totals to match.
- **UI — lookup:** **Unsettled payments** shows latest attempts across all dates. Enter a complete **Payment ID or provider reference** → **Find payment** to check the attempt, amount and deadline. Use the payment ID for earlier attempts, not a receipt or private code. There is no CSV here.
- **UI — exceptions:** for an engineer-prepared signed success received after expiry, open **Late success exceptions** on the date received. Check **Late success received**, zero captured, no sale and exclusion from closing. **Report only:** log the references and escalate. Do not settle, reopen or refund the order.
- **Evidence:** `sales-report.spec.ts`, `payment-review.spec.ts`, `trade.spec.ts`; `tests/integration/payment-review.test.ts`.

## Offline notices and consent

On the customer record, **Record consent decision → Save decision** per channel. After the next worker pass, a consented service-receipt notice appears in **Inbox → Review offline notices** as **Queued** or recorded. Withdrawing consent first gives **Suppressed / Consent withdrawn**; a new grant does not revive an old request. An exhausted request stays failed. A recorded receipt is not an external message: never send it yourself or edit the database (`notices.spec.ts`).

## Daily closing (branch manager with engineer on duty)

1. **Payment review → Daily closing:** reconcile today's Nairobi transactions against opening totals, tenders and approved refunds by method and currency. Log unmatched or late confirmations by full payment ID or provider reference, never screenshot.
2. **Sales reports:** record today's order-created totals separately. A payment today can belong to an earlier sale.
3. **Orders:** filter **Pending payment** and [check the actual deadline](#daily-opening-branch-manager). For initiated payments compare **Payment deadline** or **Payment window expired** in **Payment review**.
   - **Still open:** leave units reserved. Hand over the reference and deadline. Do not cancel or initiate another payment.
   - **Expired and unpaid:** allow the next worker pass. Refresh **Order history** and **Inventory**. Verify **Cancelled**, held units released and no sale. Escalate any lingering hold; never release it manually.
   - **Missing deadline or conflicting evidence:** hand the reference to the engineer. Shift end is not expiry.
4. **Reconciliation** for each rehearsal SKU: on hand, unavailable and reserved match movements and active holds.
5. **Services:** jobs ready for collection show their settlement; nothing was handed over unpaid.
6. **Review offline notices:** no unexpected failures.
7. Record differences and any error request IDs in the defect log. Sign out.

## When a step fails

1. Stop that activity. Do not start a new sale, initiate another payment while one is pending, change a status by hand or edit the database.
2. Log a defect (below) with the reference (`HI-`, `RCT-`, job number) and the request ID if shown. Never record private codes, passwords, phone numbers or tokens.
3. Check the order or job timeline. For an uncertain result use the [checkout](#missing-checkout-confirmation-retail-or-trade) or [counter sale and balance payment](#missing-counter-reply-sale-or-balance-payment) steps above; otherwise ask the engineer to check before retrying.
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
| UAT-07..08 stock            | Stock lead + purchasing   |                                                  |                    |                            |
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

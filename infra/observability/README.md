# Local pilot signals

This is a point-in-time check on **synthetic, isolated services**, not continuous monitoring, a performance budget or production approval. It adds no collector, alert delivery, scheduler or data retention policy. See [pilot operations](../../docs/RUNBOOK.md) for environment and recovery boundaries.

## Check availability and latency

Use Node 24 from the repository root. Start the local API against a migrated, seeded loopback database and both built Next apps with `API_BASE_URL` pointing to that API. Use only ports owned by this run. Set `$apiPort`, `$shopPort` and `$erpPort` to those port numbers in PowerShell:

```powershell
node .\infra\observability\baseline.mjs $apiPort $shopPort $erpPort 1
node .\infra\observability\baseline.mjs $apiPort $shopPort $erpPort 20
$LASTEXITCODE
```

Keep the warm-up result separate. Each invocation makes 1-50 sequential samples per target (default 10), using fresh HTTP connections to `127.0.0.1` only. No credentials, redirects, writes or body output. Each GET needs HTTP 200 and the expected body signal:

| Target      | Path                     | Signal                                              |
| ----------- | ------------------------ | --------------------------------------------------- |
| health      | `/api/v1/health`         | `status: ok` after a database `SELECT 1`            |
| catalogue   | `/api/v1/store/products` | JSON `items` array; empty is valid                  |
| home        | `/`                      | Storefront shell without the texture warning        |
| shop        | `/shop`                  | Catalogue heading text                              |
| staff_login | `/login`                 | Staff welcome heading text, not a signed-in session |

The JSON report gives `samples` per target, successful count `ok`, failure counts by reason, and nearest-rank `p50Ms`/`p95Ms` for successes only (`null` if none). Timing includes connecting, reading the body and checking it; it excludes browser hydration and user interaction. A 10-second request deadline and 2 MiB body cap bound the tool, not the service objective. Exit **0** means all checks passed, **1** means a failed check, **2** means invalid arguments. Treat missing output or abnormal termination as an incomplete check, never as green.

## Correlate API requests

The API emits one `api.request` JSON line to stdout on [response close](https://nodejs.org/docs/latest-v24.x/api/http.html#event-close_2). `time` is UTC at close; `durationMs` is monotonic elapsed time from middleware entry. `status` is the final HTTP code or `null` if [writing did not finish](https://nodejs.org/docs/latest-v24.x/api/http.html#responsewritablefinished). A completed write does not guarantee client receipt. The server-generated `requestId` matches the response `X-Request-ID`, error envelope and existing 5xx diagnostic. Never use the ID as a metric dimension or as authority to retry an operation.

`method` is allowlisted (`OTHER` otherwise). `operation` maps [matched Express routes](https://expressjs.com/en/5x/api.html#req.route) to fixed labels: `health`, `catalogue`, `product_detail`, `staff_login`, `dashboard`, `checkout`, `trade_checkout`, `payment_initiate`, `payment_callback`, `order_lookup`. Everything else, including errors before routing, is `other`. No raw URLs, parameters, headers, bodies, IPs, account or payment details belong in the event.

For a local review window, group these events by operation and status. Count 4xx, 5xx and interrupted writes separately; compare each count to total attempts and compare completed durations for the same operation and load. Do not count a separate 5xx diagnostic as another request. HTTP 200 on a callback can acknowledge a duplicate **or a failed payment**. Check actual order and tender state through authorized workflows.

## Worker health and backlog

Read the existing worker's console locally. `worker.task` identifies `hold_expiry` (order and stock expiry) or `notification_drain` (offline notices). Each task emits `failed` once per failure streak and `recovered` on its next successful run, with the streak length in `failedTicks`. A rejection in one task does not cancel the other. Counters reset on process restart; `timeMs` is Unix epoch milliseconds.

`worker.queue` is a heartbeat after the first completed tick and every sixth tick thereafter. The worker already waits ten seconds between ticks; long tasks delay the next sample. The snapshot uses one aggregate SELECT with a two-second database statement timeout (one second to acquire a transaction, three seconds for the transaction). It reads no payloads and returns no row identifiers. `status: ok` means **the read succeeded**, not that the queues are healthy. `unavailable` omits all queue gauges; it is not an empty queue. Both outcomes include the two tasks' consecutive failed-tick counts.

| Gauge                                            | How to interpret it                                                                                                                                                                                                     |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `noticePending`                                  | Distinct `QUEUED` or `RETRY` notices with an unprocessed `NotificationRequested` event. Not all outbox events, and never historical `SIMULATED`, suppressed or recorded notices.                                        |
| `noticeDue`, `noticeRetry`                       | Subsets of pending, not additional work: due means `nextAttemptAt` has arrived; retry includes notices still waiting for backoff. A retry can also be due.                                                              |
| `noticeFailed`                                   | All terminal `FAILED` notices, including those whose outbox event is processed. This is a retained total: investigate increases, not each repeated sample.                                                              |
| `ordersDue`, `reservationsDue`                   | Expired `PENDING_PAYMENT` orders and expired `ACTIVE` stock holds, respectively. They are different units and may describe the same sale; do not sum them as customers or orders.                                       |
| `noticeOldestOverdueMs`, `expiryOldestOverdueMs` | Milliseconds since the earliest due notice attempt or earliest due order/reservation expiry, measured against PostgreSQL's statement clock. Zero means no measurable overdue age; use the corresponding counts as well. |

If a heartbeat is missing, check the worker process and whether a tick is still running. A `worker.lifecycle` `stopped` line marks an orderly shutdown after disconnect; a `failed` line marks an unexpected exit. For `unavailable`, check database reachability, query permissions and contention before treating any counts as known. For rising overdue age across samples, inspect the task label and its failed ticks. For hold expiry, reconcile the branch's pending orders and reserved stock before resuming affected sales; do not clear holds or rewrite the ledger. For notice drain failures or an increase in terminal failures, use the authorized ERP **Inbox → Review offline notices** view; check attempt state and consent. Let the existing offline retry policy run. Never requeue a terminal notice, send a message manually or interpret an offline receipt as delivery. Confirm recovery with a new available sample, task recovery and stable or declining due work; terminal failure totals need not return to zero.

## Incident actions

1. On a nonzero check, `null` status or 5xx, note UTC, build, operation, counts and request ID if available. Check process readiness, port assignments and database connectivity first. `transport`/`timeout` indicate incomplete transport; `http_*` identifies a non-200; `invalid_body`/`oversize` call for checking the target, response contract and page changes. Repeat once on the same isolated setup. Escalate persistent failure or latency changes under comparable conditions to the application owner.
2. Review checkout and callback rejections separately. Check the test adapter configuration for unexpected 403s and use authorized reconciliation for 409s, missing confirmations or mismatches. Stop affected intake and escalate ambiguous settlement to operations and finance. Do not replay callbacks, create another order, release stock, refund or infer success from telemetry.
3. If private data appears, stop collection and sharing, restrict existing evidence and escalate to the privacy lead. Keep raw logs and browser traces out of commits and tickets. Before resuming, repeat the probe and affected synthetic journey, confirm reconciliation and document the outcome. Production paging, owners, thresholds, retention and response procedures still need approval.

## Local evidence

One shared Windows host, Node 24.7.0, built Nest and Next apps, disposable PostgreSQL 16.16, synthetic seed. One warm-up round then 20 requests per target; all **100/100** passed. These small samples include host contention and are not a load test, uptime estimate or SLO.

| Target      | p50 ms |  p95 ms |
| ----------- | -----: | ------: |
| health      |  17.34 |  674.47 |
| catalogue   |  36.97 |  195.74 |
| home        | 836.20 | 1820.02 |
| shop        | 112.26 |  811.69 |
| staff_login |  25.99 |  249.50 |

Separately, local Chromium signed in and navigated to the staff dashboard five times (navigation through visible "At a glance": p50 2032.99 ms, p95 3048.02 ms). A synthetic storefront journey placed an order, initiated offline payment and showed confirmation after a signed callback. API events recorded checkout 201/400, callback 403/200/200 (rejection, acceptance, duplicate); all 184 recorded request IDs were distinct and the events excluded the synthetic private markers.

`tests/unit/baseline.test.ts` exercises the CLI on loopback. `tests/integration/telemetry.test.ts` verifies correlation, final response codes, denied access, error privacy and disconnects on the actual API. Run via the [isolated verification steps](../../README.md#verify-in-a-separate-database). The browser and timing observations above are separate from those automated checks.

On a separate disposable PostgreSQL 16.16 instance, denying and then restoring table reads made the compiled worker report each task's failure and recovery independently. Five consecutive notification-drain failures produced one failure transition; the heartbeat reported `unavailable` without counts. After access was restored, the drain reported `recovered` with `failedTicks: 5`, and the next sample showed zero backlog. The termination handler disconnected and the process exited 0.

The commerce and notice integration suites passed all 18 tests on that instance. Their queue assertions cover expired orders and reservations before and after the sweep, delayed and due retries, exhausted attempts, recovery to an offline receipt, and exclusion of unrelated events and historical simulations. These are local checks, not evidence of live delivery or production queue capacity.

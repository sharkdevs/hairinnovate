# Delivery plan

The custom platform has one operational database, one API, a worker, and two web applications. This is the dependency order, not a calendar commitment. Each row is a separately testable increment. The status log records what actually passed; a schema or screen alone does not close a row.

| Milestone                  | Predecessor            | Ship and verify                                                                                                                       | Status      |
| -------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| Discovery                  | None                   | Map the 17 baseline documents, workflows, decisions, risks and acceptance scenarios                                                   | implemented |
| Development platform       | Discovery              | Reproducible install, empty PostgreSQL migration, synthetic seed, role separation, staff access revocation                            | local pilot |
| Catalogue and stock        | Platform               | Publish a variant, find it on mobile, receive stock, reconcile movements and race two reservations for the final unit                 | local pilot |
| Retail checkout            | Catalogue              | Cart to pickup/delivery order, authoritative total, verified test-provider result, duplicate/failure/expiry handling, secure tracking | local pilot |
| Branch operations          | Stock and identity     | Guest/customer POS receipt, part payment and balance, supplier receipt and damaged stock, transfer and approved correction            | local pilot |
| Service custody            | Customers and identity | Request/custom specification to intake, quote/approval, assignment, materials, QC, billing and signed handover                        | local pilot |
| Trade and assisted sales   | Orders and identity    | Approved trade price/minimum, bulk order, contact matching, agent assignment, opt-in and linked sales                                 | local pilot |
| Refunds and reconciliation | Payments and ledger    | Approve refund, original-payment link, compensating stock, audit and operational exception handling                                   | local pilot |
| Management                 | Transaction history    | Check sales by channel and branch, outstanding orders, job workload, cost-restricted margin and CSV                                   | local pilot |
| Pilot and launch           | All P0 workflows       | Isolated staging, restore drill, signed opening balances, provider approval, UAT, release/rollback and training                       | blocked     |

P1: secure lookup, customer accounts, import/export, count/reorder, trade pricing, inbox, reports. P2: approved credit and consent-aware campaigns; no autonomous messages, tax treatment, discount rules or credit limits implied. Start with one pilot organisation and branch. No Shopify, payroll or general accounting.

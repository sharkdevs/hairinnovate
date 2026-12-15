# Requirements to evidence

Scenario numbers identify acceptance cases, not test results. Unit rules, PostgreSQL integration, API authorization and browser journeys are distinct gates.

| Requirements / journey | Owning boundary | Acceptance evidence required |
|---|---|---|
| WEB-01..03; category, collection, SKU, images, attributes, publication, search/filter | Catalogue, storefront, ERP | UAT-01: unpublished/archived absent from public detail/search, variant stock and decimal retail price accurate, cost private |
| WEB-04..07; retail checkout and payment | Cart, orders, payments, inventory | UAT-02..05: repricing, required details, stock race, retry, duplicate submission/callback, wrong currency/amount rejected, no premature paid order |
| WEB-08..09; secure tracking, accounts, promotions | Identity and commerce | Unrelated customer cannot read order; promotions only per approved policy |
| POS, customers, partial payments, attribution | Sales, customers | UAT-06: correct SKU, branch, authorized discount, outstanding balance, receipt and stock in one transaction |
| Procurement and ledger | Inventory | UAT-07..08: accepted vs damaged receipt, transfer balances, reservation release/expiry, count variance, reason and immutable actor |
| Service/custom intake, custody, assignment, approvals, materials, QC, collection | Jobs | UAT-09..12: changed scope requires reapproval, verify collector and settlement before handover, photo consent |
| Order fulfilment, return, refund and disposition | Orders/payments | UAT-13: authorized approval linked to original tender, no double reversal, stock disposition reconciles |
| Roles, audit, data protection | Identity, all staff routes | UAT-14: disabled session rejected, wrong role denied when calling API directly, costs/credit/price/refunds independently controlled |
| Contact matching, preferences, trade and inbox | CRM, communications, pricing | Approved trade price and minimum; prevent duplicate phone identity; attribution retained; notification retry without live messaging |
| Operational workload, channel sales, margin/export | Reports | UAT-15: totals reconcile with ledger and tender, restricted cost/margin and exports |
| Resilience, accessibility, deployment, restore | Infrastructure and QA | Clean install, DB migration, concurrency, keyboard/mobile and axe checks, logs without PII, isolated restore and pilot sign-off |

Source inputs read: documentation index; vision; product requirements; journeys; UX; architecture; domain model; API/event contracts; integrations; privacy; infrastructure; testing; roadmap; runbook; UAT; decisions; glossary. Source files are retained locally and excluded from public history.

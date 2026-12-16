# Release gates and unresolved decisions

| Gate                        | Owner / required decision                                                                                        | Safe path meanwhile                                                 |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Data and branding           | Client: approved images, catalogue, prices, sellable units, opening counts, locations, migration sources         | Clearly synthetic fixtures; never publish them as client inventory  |
| Payments and invoicing      | Finance: merchant eligibility, provider, callback verification, reconciliation, tax/invoice/refund rules         | Isolated test adapter; no capture, refund or tax claim              |
| Delivery and services       | Operations: delivery zones/fees, pickup terms, custody, deposits, collector verification and returns disposition | Test scenarios only, no implied contractual promises                |
| Wholesale and messaging     | Owner: approved trade terms, credit, opt-ins, Meta onboarding and templates                                      | Disabled credit/live messaging; manual attribution                  |
| Production privacy/security | Responsible lead: MFA enrolment, retention, privacy notice, access/export policy, secrets and incident contact   | Restrict internal routes, synthetic non-production data             |
| Release                     | Sponsor: staging/production infrastructure, RPO/RTO, offsite backups, restore drill, policy sign-off and UAT     | Run local/CI checks only; never equate them to production readiness |

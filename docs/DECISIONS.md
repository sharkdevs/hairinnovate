# Decisions and assumptions

| ID | Decision and reason | Review trigger |
|---|---|---|
| D01 | Use TypeScript, pnpm/Turbo, Next.js storefront/ERP, NestJS modular monolith, Prisma and PostgreSQL. SQLite would not exercise the production reservation and transactional locking behaviour. | Measured bottleneck, not projected scale |
| D02 | Persist NUMERIC money plus ISO currency (initial KES); use integer quantities for individual sellable units. Keep timestamps with timezone, display Africa/Nairobi. | Fractional sale unit or second currency approved |
| D03 | Ledger entries and state history are append-only. Reservations and movements update the projection in the same transaction. Repair through compensating entries. | Reconciliation failure |
| D04 | Keep staff and buyer identities separate; no grant of enterprise permissions by a public client. Re-evaluate authorization on requests, not only at login. | MFA/identity provider onboarding |
| D05 | Isolated test accounts, catalogue, payments and communications are synthetic. Do not copy client stock, prices, personal data or credentials into source or fixtures. | Approved import with sign-off |
| D06 | No provider is live. Production activation, tax/rates, return terms, credit policy, media rights and retention need named business approval. | Formal onboarding/policy record |
| D07 | Source pack remains intact locally, not redistributed through the public repository. Commit derived engineering artefacts only. | Explicit release permission |

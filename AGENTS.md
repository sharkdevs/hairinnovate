# Hair Innovate delivery

Read `docs/DELIVERY_PLAN.md`, `docs/IMPLEMENTATION_STATUS.md`, `docs/REQUIREMENTS_TRACEABILITY.md`, `docs/DECISIONS.md` and `docs/KNOWN_GAPS.md` first. Where available locally, consult the original operating contract and discovery pack; they are not public assets.

The TypeScript modular monolith owns operational rules. Put each Nest module under `apps/api/src/<domain>`; register it with the app module. Use `/api/v1` REST routes, bounded input validation, explicit public projections, resource/role authorization and shared transactions. `apps/worker` handles background work; no live provider may be used in tests. Put cross-surface transport types in `packages/contracts`, schemas in `packages/validation`, display primitives in `packages/ui`, runtime policy in `packages/config`, pure helpers in `packages/shared`. Keep domain/database code out of browser bundles.

Use Next App Router under `apps/erp/app` for staff pages and `apps/storefront/app` for customer pages. A hidden menu is not an authorization check. Add tests for rejection as well as success. Coordinate schema changes through one migration owner; add migrations, do not edit an applied migration. Keep seed rows synthetic. Never expose cost, payment secrets, raw provider payloads or internal notes in shop DTOs.

Ship focused increments; update traceability and actual verification evidence. Do not implement unconfirmed financial, privacy or communications policy as a production default.

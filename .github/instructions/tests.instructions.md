---
applyTo: "**/*.test.ts,**/*.spec.ts,tests/**/*"
---

Use deterministic synthetic fixtures, disposable local PostgreSQL and test-only provider adapters. Cover denial, retries, concurrent attempts and rollback; never point tests at a real merchant or customer account.

Browser projects share one loopback API and run serially. Await `takeStaffLoginSlot()` from `tests/e2e/staff-login-window.ts` before each staff sign-in (including fixture HTTP requests and negative credential checks). Keep the API's actual rate limits and authorization in place. Wait for the saved result of a staff action before navigating away or starting the next form.

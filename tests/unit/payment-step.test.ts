import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  canInitiate,
  paymentProblem,
  paymentStep,
} from "../../apps/storefront/lib/payment-step";

const now = Date.parse("2026-12-15T09:00:00Z");
const order = (
  paymentStatus: string,
  expiresAt: string | null,
  status = "PENDING_PAYMENT",
) => ({
  status,
  paymentStatus,
  expiresAt,
});
const later = "2026-12-15T09:15:00Z",
  earlier = "2026-12-15T08:59:59Z";

test("test payment can start only on a valid hold that is unpaid or definitively failed", () => {
  const steps = {
    start: order("UNPAID", later),
    retry: order("FAILED", later),
    waiting: order("PENDING", later),
    ended: order("UNPAID", earlier),
    unresolved: order("PENDING", earlier),
  };
  for (const [step, o] of Object.entries(steps))
    assert.equal(paymentStep(o, now), step);
  assert.equal(paymentStep(order("FAILED", earlier), now), "ended");
  assert.equal(
    paymentStep(order("UNPAID", "2026-12-15T09:00:00Z"), now),
    "ended",
  );
  assert.equal(paymentStep(order("UNPAID", null), now), "ended");
  assert.equal(paymentStep(order("UNPAID", "not a date"), now), "ended");
  assert.equal(paymentStep(order("SUCCEEDED", later), now), "check");
  assert.equal(
    paymentStep(order("CANCELLED", earlier, "CANCELLED"), now),
    "cancelled",
  );
  assert.equal(
    paymentStep(order("SUCCEEDED", null, "CONFIRMED"), now),
    "settled",
  );
  const offered = (
    [
      "start",
      "retry",
      "waiting",
      "unresolved",
      "ended",
      "cancelled",
      "check",
      "settled",
    ] as const
  ).filter(canInitiate);
  assert.deepEqual(offered, ["start", "retry"]);
});

test("uncertain initiation outcomes ask the shopper to refresh instead of assuming failure", () => {
  assert.match(paymentProblem(409)!, /Nothing new was started.*Refresh status/);
  assert.match(
    paymentProblem(503)!,
    /couldn.t confirm.*Don.t assume it failed/,
  );
  assert.match(paymentProblem(500)!, /couldn.t confirm/);
  assert.match(paymentProblem(429)!, /Refresh status/);
  assert.equal(paymentProblem(404), null);
});

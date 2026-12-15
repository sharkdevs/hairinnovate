import { strict as assert } from "node:assert";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import { paymentProvider } from "../../apps/api/src/commerce/payment-provider";
import { signTestCallback } from "../../apps/api/src/commerce/rules";

test("only the isolated test adapter can initiate or verify offline events", (t) => {
  const original = process.env;
  process.env = { ...original };
  t.after(() => {
    process.env = original;
  });
  const secret = randomBytes(32).toString("hex");
  process.env.NODE_ENV = "test";
  process.env.APP_ENV = "test";
  process.env.COMMERCE_TEST_CALLBACK_SECRET = secret;
  assert.throws(() => paymentProvider("daraja"), { status: 404 });
  const provider = paymentProvider("test");
  const attempt = provider.initiate();
  assert.equal(attempt.provider, "test");
  assert.match(attempt.providerReference, /^test-[a-f0-9]{24}$/);
  assert.notEqual(
    provider.initiate().providerReference,
    attempt.providerReference,
  );
  const event = {
    eventId: randomUUID(),
    orderNumber: "HI-" + "1".repeat(24),
    paymentId: randomUUID(),
    attemptId: randomUUID(),
    providerReference: attempt.providerReference,
    amount: "1.00",
    currency: "KES",
    status: "SUCCEEDED" as const,
  };
  const signature = signTestCallback(event, secret);
  provider.verify(event, signature);
  assert.throws(
    () => provider.verify({ ...event, amount: "2.00" }, signature),
    {
      status: 403,
    },
  );
  process.env.APP_ENV = "staging";
  assert.throws(() => paymentProvider("test"), { status: 503 });
});

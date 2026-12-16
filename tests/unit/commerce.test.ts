import { strict as assert } from "node:assert";
import { randomBytes, randomUUID } from "node:crypto";
import * as dto from "../../apps/api/src/commerce/input";
import { callbackSecret } from "../../apps/api/src/commerce/shared";
import {
  saleAlreadyRecorded,
  saleFailure,
  saleNotRecorded,
  saleUnconfirmed,
} from "../../apps/erp/lib/sale-outcome";
import {
  catalogueSelection,
  purchasedSelection,
} from "../../apps/api/src/commerce/line-selection";
import { test } from "node:test";
import {
  cents,
  money,
  fingerprint,
  canAdvance,
  validCallbackSignature,
  signTestCallback,
  orderCapability,
  matchesCapability,
  capabilityHash,
} from "../../apps/api/src/commerce/rules";

test("money is exact at the NUMERIC(14,2) boundary; rejects floats, exponents and overflow", () => {
  assert.equal(
    money(cents("999999999999.98") + cents("0.01")),
    "999999999999.99",
  );
  for (const invalid of ["1.001", "-1", "1e2", "00.04", "1000000000000.00"]) {
    assert.throws(() => cents(invalid));
  }
  assert.throws(() => money(100000000000000n));
});

test("purchase thumbnails skip unsafe media and illustrations for a different texture", () => {
  const name = "Synthetic curl";
  const thumbnail = {
    url: "/illustrations/curly.svg",
    alt: "Curly illustration",
  };
  const selection = catalogueSelection(
    {
      name,
      media: [
        { url: "data:image/svg+xml,test", alt: "Not approved" },
        { url: "/illustrations/straight.svg", alt: "Straight illustration" },
        thumbnail,
      ],
    },
    { Texture: "Curly" },
  );
  assert.deepEqual(selection.thumbnail, thumbnail);
  assert.deepEqual(
    purchasedSelection({ ...selection, internalNote: "private" }),
    selection,
  );
  assert.deepEqual(
    purchasedSelection({
      ...selection,
      thumbnail: { ...thumbnail, url: "//other.invalid/img" },
    }),
    { ...selection, thumbnail: null },
  );
  assert.equal(purchasedSelection(null), null);
});

test("fulfilment follows the correct method and cannot impersonate settlement", () => {
  assert.equal(canAdvance("PENDING_PAYMENT", "CONFIRMED", "PICKUP"), false);
  assert.equal(canAdvance("PROCESSING", "READY_FOR_DISPATCH", "PICKUP"), false);
  assert.equal(
    canAdvance("READY_FOR_DISPATCH", "COMPLETED", "DELIVERY"),
    false,
  );
  assert.equal(canAdvance("READY_FOR_DISPATCH", "SHIPPED", "DELIVERY"), true);
  assert.equal(canAdvance("READY_FOR_PICKUP", "COMPLETED", "PICKUP"), true);
  assert.equal(canAdvance("COMPLETED", "PROCESSING", "PICKUP"), false);
});

test("callbacks bind every monetary and identity field and reject malformed signatures", () => {
  const secret = randomBytes(32).toString("hex");
  const event = {
    eventId: "event-1",
    orderNumber: "order-1",
    paymentId: "payment-1",
    attemptId: "attempt-1",
    providerReference: "ref-1",
    amount: "10.05",
    currency: "KES",
    status: "SUCCEEDED" as const,
  };
  const signature = signTestCallback(event, secret);
  assert.equal(validCallbackSignature(event, signature, secret), true);
  for (const field of Object.keys(event)) {
    assert.equal(
      validCallbackSignature({ ...event, [field]: "other" }, signature, secret),
      false,
    );
  }
  for (const bad of [undefined, "", signature.slice(1), "z".repeat(64)]) {
    assert.equal(validCallbackSignature(event, bad, secret), false);
  }
});

test("idempotency ignores property order, not value changes; guest capability is bound to the order", () => {
  assert.equal(fingerprint({ x: 1, y: 2 }), fingerprint({ y: 2, x: 1 }));
  assert.notEqual(fingerprint({ x: 1 }), fingerprint({ x: 2 }));
  const cartSecret = randomBytes(32).toString("base64url");
  const lookup = orderCapability(cartSecret, "order-1");
  assert.ok(matchesCapability(lookup, capabilityHash(lookup)));
  assert.ok(
    !matchesCapability(
      orderCapability(cartSecret, "order-2"),
      capabilityHash(lookup),
    ),
  );
  assert.ok(!matchesCapability(undefined, capabilityHash(lookup)));
});

test("a register sale reads as not recorded only for a recognised sale conflict, as recorded for a reused form key, otherwise as unconfirmed", () => {
  assert.equal(
    saleFailure(409, "Conflicting idempotency key"),
    saleAlreadyRecorded,
  );
  for (const reason of [
    "Basket pricing changed. Review the current quote before recording the sale.",
    "Not enough available stock at this location.",
    "Insufficient stock or stock limit exceeded",
  ])
    assert.equal(saleFailure(409, reason), saleNotRecorded);
  // A generic or unfamiliar conflict, a server error or no reply may follow a committed sale.
  for (const [status, reason] of [
    [409, "Conflicting record or concurrent change"],
    [409, "Basket pricing changed"],
    [409, undefined],
    [500, "Internal server error"],
    [503, undefined],
  ] as const)
    assert.equal(saleFailure(status, reason), saleUnconfirmed);
  assert.equal(saleFailure(400, "tender.amount: Invalid"), undefined);
  for (const guidance of [saleAlreadyRecorded, saleUnconfirmed])
    assert.match(
      guidance,
      /Do not take or record the payment again.*Keep this register open.*Orders.*another tab.*original receipt/,
    );
});

test("checkout only accepts explicit test tender, canonical contact, bounded tags and method-specific delivery details", () => {
  const valid = {
    cartId: randomUUID(),
    reviewKey: "a".repeat(64),
    customer: { name: "Synthetic", phone: "(0700) 000-000" },
    fulfilment: { method: "PICKUP" },
    paymentMethod: "TEST",
  };
  assert.equal(dto.read(dto.checkout, valid).customer.phone, "+254700000000");
  for (const patch of [
    { paymentMethod: "CASH" },
    { status: "SUCCEEDED" },
    { total: "0.01" },
    { customerId: randomUUID() },
    { fulfilment: { method: "DELIVERY" } },
    { fulfilment: { method: "PICKUP", address: "unexpected" } },
    { attribution: { campaign: "a".repeat(81) } },
    { attribution: { source: "a\0b" } },
  ]) {
    assert.throws(() => dto.read(dto.checkout, { ...valid, ...patch }));
  }
});

test("test tender refuses production, unknown environments and short signing secrets", () => {
  const keys = [
    "NODE_ENV",
    "APP_ENV",
    "COMMERCE_TEST_CALLBACK_SECRET",
  ] as const;
  const old = keys.map((k) => process.env[k]);
  try {
    process.env.NODE_ENV = "production";
    process.env.APP_ENV = "local";
    process.env.COMMERCE_TEST_CALLBACK_SECRET = randomBytes(32).toString("hex");
    assert.throws(callbackSecret);
    process.env.NODE_ENV = "test";
    process.env.APP_ENV = "staging";
    assert.throws(callbackSecret);
    process.env.APP_ENV = "test";
    process.env.COMMERCE_TEST_CALLBACK_SECRET = "short";
    assert.throws(callbackSecret);
  } finally {
    keys.forEach((k, i) => {
      const v = old[i];
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    });
  }
});

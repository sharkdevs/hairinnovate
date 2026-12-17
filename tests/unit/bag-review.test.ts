import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  needsAttention,
  readCheckout,
  stockIssues,
  stockMessage,
} from "../../apps/storefront/lib/bag-review";
import {
  addedQuantity,
  bagQuantityLimit,
  cartUnits,
  minimumCorrection,
  parseBagQuantity,
} from "../../apps/storefront/lib/bag-quantity";
import {
  bagUnits,
  publishBagUnits,
  refreshBagUnits,
} from "../../apps/storefront/lib/bag-units";

const line = (variantId: string, quantity: number) => ({
  variantId,
  sku: `SYN-${variantId}`,
  quantity,
});

test("stock issues report every over-quantity line without proposing a substitute or changing the bag", () => {
  const bag = {
    items: [line("a", 3), line("b", 1), line("c", 2)],
    tradeIssues: [line("d", 1)],
    stock: [
      { variantId: "a", available: 2 },
      { variantId: "b", available: 1 },
      { variantId: "c", available: 0 },
      { variantId: "d", available: 0 },
    ],
  };
  const issues = stockIssues(bag);
  assert.deepEqual(
    issues.map((i) => [i.variantId, i.quantity, i.available]),
    [
      ["a", 3, 2],
      ["c", 2, 0],
      ["d", 1, 0],
    ],
  );
  assert.equal(bag.items[0]!.quantity, 3);
  assert.match(stockMessage(issues[0]!), /Only 2 of SYN-a .* cart has 3/);
  assert.match(
    stockMessage(issues[1]!),
    /SYN-c is out of stock.*rest of your cart is kept/,
  );
  assert.equal(
    needsAttention({ items: [line("b", 1)], stock: bag.stock }),
    false,
  );
  assert.equal(needsAttention({ items: [line("b", 1)] }), false);
  assert.equal(
    needsAttention({ items: [line("b", 1)], unavailableItems: [{}] }),
    true,
  );
});

test("checkout validation names each correctable field and keeps the shopper's entries", () => {
  const form = (values: Record<string, string>) => (key: string) =>
    values[key] ?? null;
  const base = {
    name: "  Synthetic shopper ",
    phone: "12345",
    method: "DELIVERY",
    address: "",
    pickupReviewKey: "p".repeat(64),
    deliveryReviewKey: "d".repeat(64),
  };
  const invalid = readCheckout(form(base), false);
  assert.deepEqual(Object.keys(invalid.errors).sort(), [
    "address",
    "confirm",
    "phone",
  ]);
  assert.match(invalid.errors.phone!, /Kenyan mobile/);
  assert.match(invalid.errors.address!, /delivery address, or choose pickup/);
  assert.deepEqual(invalid.values, {
    name: "Synthetic shopper",
    phone: "12345",
    method: "DELIVERY",
    address: "",
  });
  const valid = readCheckout(
    form({
      ...base,
      phone: "0712 345-678",
      address: "Synthetic Lane",
      confirm: "on",
    }),
    false,
  );
  assert.deepEqual(valid.errors, {});
  assert.equal(valid.reviewKey, base.deliveryReviewKey);
  const pickup = readCheckout(
    form({ ...base, phone: "+254712345678", method: "PICKUP", confirm: "on" }),
    false,
  );
  assert.deepEqual(pickup.errors, {});
  assert.equal(pickup.reviewKey, base.pickupReviewKey);
  const unoffered = readCheckout(
    form({ ...base, deliveryReviewKey: "", address: "x", confirm: "on" }),
    false,
  );
  assert.match(unoffered.errors.method!, /isn’t offered/);
  assert.deepEqual(
    readCheckout(form({ method: "PICKUP", confirm: "on" }), true).errors,
    {},
  );
  assert.ok(readCheckout(form({ method: "COURIER" }), true).errors.method);
});

test("bag quantities match the cart API limit of 1,000 without clamping", () => {
  assert.equal(bagQuantityLimit, 1000);
  assert.equal(parseBagQuantity("1000"), 1000);
  assert.equal(parseBagQuantity(" 999 "), 999);
  assert.equal(parseBagQuantity("0"), 0);
  for (const bad of ["1001", "9999", "10000", "-1", "2.5", "1e3", ""])
    assert.equal(parseBagQuantity(bad), null, bad);

  assert.deepEqual(addedQuantity(0, 1000), { quantity: 1000 });
  assert.deepEqual(addedQuantity(400, 600), { quantity: 1000 });
  const over = addedQuantity(400, 601);
  assert.ok("error" in over);
  assert.match(
    over.error,
    /already has 400 .* up to 1,000 .* add 600 or fewer/,
  );
  const full = addedQuantity(1000, 1);
  assert.ok("error" in full);
  assert.match(full.error, /already has 1,000 .* the most one order can hold/);
});

test("a trade minimum above the bag limit is never offered as a correction", () => {
  assert.equal(minimumCorrection(1000, 1000), "change");
  assert.equal(minimumCorrection(1000, 999), "short");
  assert.equal(minimumCorrection(3, 2), "short");
  assert.equal(minimumCorrection(1001, 5000), "over-limit");
  assert.equal(minimumCorrection(10000, 0), "over-limit");
});

test("the header bag counts every piece, including lines that are no longer available, not the number of lines", () => {
  assert.equal(cartUnits({ items: [] }), 0);
  assert.equal(
    cartUnits({
      items: [line("a", 3), line("b", 1)],
      unavailableItems: [{ quantity: 2 }],
    }),
    6,
  );
});

test("the header count reads once per moment and never lets a slower, superseded or failed read replace a newer count", async () => {
  const answers: ((reply: Response | Error) => void)[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (() =>
    new Promise<Response>((resolve, reject) =>
      answers.push((reply) =>
        reply instanceof Error ? reject(reply) : resolve(reply),
      ),
    )) as typeof fetch;
  const turn = () => new Promise((resolve) => setTimeout(resolve, 5));
  const reply = (n: number, units: unknown, status = 200) =>
    answers[n]!(new Response(JSON.stringify({ units }), { status }));
  try {
    publishBagUnits(2);
    // The header and the cart page both ask after a page change: one read serves both.
    const read = refreshBagUnits();
    assert.equal(refreshBagUnits(), read);
    await turn();
    assert.equal(answers.length, 1);
    // An add's own result lands while that read is out; the older answer is dropped.
    publishBagUnits(3);
    reply(0, 1);
    await read;
    assert.equal(bagUnits(), 3);
    // Overlapping reads: only the latest applies, even when the earlier one answers last.
    const first = refreshBagUnits();
    await turn();
    const second = refreshBagUnits();
    await turn();
    reply(2, 5);
    await second;
    reply(1, 4);
    await first;
    assert.equal(bagUnits(), 5);
    // A failed, offline or malformed read keeps the last known count.
    for (const [n, answer] of [
      [3, () => reply(3, null, 503)],
      [4, () => answers[4]!(new Error("offline"))],
      [5, () => reply(5, -1)],
      [6, () => reply(6, "7")],
    ] as const) {
      const pending = refreshBagUnits();
      await turn();
      assert.equal(answers.length, n + 1);
      answer();
      await pending;
    }
    assert.equal(bagUnits(), 5);
  } finally {
    globalThis.fetch = realFetch;
  }
});

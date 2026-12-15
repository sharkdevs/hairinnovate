import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  needsAttention,
  readCheckout,
  stockIssues,
  stockMessage,
} from "../../apps/storefront/lib/bag-review";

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
  assert.match(stockMessage(issues[0]!), /Only 2 of SYN-a .* bag has 3/);
  assert.match(
    stockMessage(issues[1]!),
    /SYN-c is out of stock.*rest of your bag is kept/,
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

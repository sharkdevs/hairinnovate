import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  alreadySubmitted,
  bagNotOpen,
  checkBag,
  checkMessages,
  checkMiss,
  conflictOutcome,
  unknownOutcome,
} from "../../apps/storefront/lib/checkout-outcome";
import { readCheckout } from "../../apps/storefront/lib/bag-review";

const line = { variantId: "a", sku: "SYN-A", quantity: 2 };
const bag = (extra: object = {}) => ({ items: [line], ...extra });

test("only the original submitted bag can open or continue an order check", () => {
  const original = { id: "original", submitted: true };
  assert.equal(checkBag("original", original), undefined);
  for (const submitted of [true, false])
    assert.equal(
      checkBag("original", { id: "replacement", submitted }),
      checkMessages.changed,
    );
  assert.equal(
    checkBag("original", { ...original, submitted: false }),
    checkMessages.changed,
  );
  assert.equal(checkBag("original", null), checkMessages.notOpen);
});

test("a rejected checkout says nothing was ordered only when the re-read bag has no order", () => {
  assert.equal(conflictOutcome(bag({ submitted: true })), alreadySubmitted);
  assert.equal(
    conflictOutcome(
      bag({
        submitted: true,
        stock: [{ variantId: "a", available: 0 }],
        tradeIssues: [line],
      }),
    ),
    alreadySubmitted,
  );
  const unread = conflictOutcome(null);
  assert.match(unread, /couldn.t check whether an earlier one did/);
  for (const message of [alreadySubmitted, unread, unknownOutcome, bagNotOpen])
    assert.doesNotMatch(message, /Nothing was ordered|add your items again/);

  assert.match(
    conflictOutcome(bag({ stock: [{ variantId: "a", available: 1 }] })),
    /Only 1 of SYN-A .* Nothing was ordered/,
  );
  assert.match(
    conflictOutcome(bag({ unavailableItems: [{}] })),
    /no longer available\. Nothing was ordered/,
  );
  assert.match(
    conflictOutcome(bag({ submitted: false, tradeIssues: [line] })),
    /trade quote changed\. Nothing was ordered/,
  );
  assert.match(
    conflictOutcome(bag()),
    /changed since this page loaded\. Nothing was ordered/,
  );
});

test("an unknown outcome asks for the same details once more instead of a new order", () => {
  assert.match(
    unknownOutcome,
    /couldn.t confirm whether your order was placed/,
  );
  assert.match(
    unknownOutcome,
    /Don.t start a new cart or change these details/,
  );
  // Recovery isn't promised: a changed catalogue can stop an exact retry from matching.
  assert.doesNotMatch(unknownOutcome, /you.ll see it/);
  assert.match(
    unknownOutcome,
    /prices or options have changed since, it may not be matched here: use Track your order/,
  );
  assert.match(
    alreadySubmitted,
    /didn.t place another.*Check your order with exactly the details/,
  );
  assert.match(bagNotOpen, /didn.t place an order.*another tab/);
});

test("checking an existing order never invites a new one and stops after a repeated mismatch", () => {
  for (const message of [
    ...Object.values(checkMessages),
    checkMiss(1).error,
    checkMiss(2).error,
  ]) {
    assert.doesNotMatch(
      message,
      /nothing (?:has been|was) ordered|order again|place (?:it|a new)|confirm the new total/i,
    );
  }
  assert.match(
    checkMessages.changed,
    /wasn.t sent.*didn.t change your current cart/,
  );
  assert.deepEqual(
    [checkMiss(1).closed, checkMiss(2).closed, checkMiss(3).closed],
    [false, true, true],
  );
  assert.match(checkMiss(1).error, /try once more.*Track your order/);
  assert.match(checkMiss(2).error, /can.t be shown here.*Track your order/);

  const blank = (key: string) => (key === "method" ? "PICKUP" : null);
  assert.match(
    readCheckout(blank, false, true).errors.confirm!,
    /exactly the details you used for this cart.s order/,
  );
  assert.match(
    readCheckout(blank, false).errors.confirm!,
    /Confirm the items, total/,
  );
  const delivery = (key: string) =>
    key === "method" ? "DELIVERY" : key === "deliveryReviewKey" ? "key" : null;
  for (const trade of [false, true]) {
    const { errors } = readCheckout(delivery, trade, true);
    assert.match(errors.address!, /address you used/);
    assert.doesNotMatch(errors.address!, /choose pickup/i);
  }
});

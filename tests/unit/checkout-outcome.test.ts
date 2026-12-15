import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  alreadySubmitted,
  bagNotOpen,
  conflictOutcome,
  unknownOutcome,
} from "../../apps/storefront/lib/checkout-outcome";

const line = { variantId: "a", sku: "SYN-A", quantity: 2 };
const bag = (extra: object = {}) => ({ items: [line], ...extra });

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
  assert.match(unknownOutcome, /Don.t start a new bag or change these details/);
  assert.match(
    alreadySubmitted,
    /didn.t place another.*exactly the same details/,
  );
  assert.match(bagNotOpen, /didn.t place an order.*another tab/);
});

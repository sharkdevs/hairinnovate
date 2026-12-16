import { strict as assert } from "node:assert";
import { test } from "node:test";
import { orderQuery, readOrderFilters } from "../../apps/erp/lib/orders";

test("order register pages keep the exact reference and status; stale filters reset to all orders", () => {
  const reference = "HI-0123456789abcdef01234567";
  const filters = readOrderFilters({
    reference: `  ${reference}  `,
    status: "PENDING_PAYMENT",
    offset: "30",
  });
  assert.deepEqual(filters, {
    reference,
    status: "PENDING_PAYMENT",
    offset: 30,
  });
  assert.equal(
    orderQuery(filters),
    `reference=${reference}&status=PENDING_PAYMENT&offset=30`,
  );
  assert.equal(
    orderQuery(filters, 0),
    `reference=${reference}&status=PENDING_PAYMENT`,
  );
  assert.equal(
    orderQuery(readOrderFilters({ status: "CANCELLED" }), 60),
    "status=CANCELLED&offset=60",
  );
  assert.deepEqual(
    readOrderFilters({
      reference: "x".repeat(90),
      status: ["DRAFT"],
      offset: "-5",
    }),
    { reference: "x".repeat(64), status: "", offset: 0 },
  );
  assert.equal(orderQuery(readOrderFilters({})), "");
});

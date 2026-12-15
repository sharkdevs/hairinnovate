import assert from "node:assert/strict";
import { test } from "node:test";
import { reportRange } from "../../apps/erp/lib/reports";

test("sales reports reject calendar rollovers at either end of the period", () => {
  for (const date of ["2023-02-29", "2024-02-30", "2024-04-31", "2024-13-01"]) {
    assert.equal(
      reportRange({ from: date, to: `${date.slice(0, 4)}-12-31` }),
      null,
      date,
    );
    assert.equal(reportRange({ to: date }), null, date);
  }
});

test("inclusive Nairobi dates become a half-open interval of at most 366 days", () => {
  assert.deepEqual(
    Object.fromEntries(reportRange({ from: "2024-02-29", to: "2024-02-29" })!),
    { from: "2024-02-28T21:00:00.000Z", to: "2024-02-29T21:00:00.000Z" },
  );
  assert.ok(reportRange({ from: "2024-01-01", to: "2024-12-31" }));
  assert.equal(reportRange({ from: "2024-01-01", to: "2025-01-01" }), null);
  assert.equal(reportRange({ from: "2024-03-01", to: "2024-02-29" }), null);
});

test("missing bounds preserve the API's rolling 30-day default", () => {
  assert.equal(reportRange({ from: "", to: "" })?.size, 0);
  assert.deepEqual(Object.fromEntries(reportRange({ to: "2024-03-01" })!), {
    to: "2024-03-01T21:00:00.000Z",
  });
});

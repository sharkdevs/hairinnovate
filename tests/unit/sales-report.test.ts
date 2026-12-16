import assert from "node:assert/strict";
import { test } from "node:test";
import { reportRange } from "../../apps/erp/lib/reports";
import {
  dashboardDates,
  change,
  currencySales,
} from "../../apps/erp/components/sales-metrics";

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

test("dashboard presets include today in Nairobi and handle leap days", () => {
  const now = new Date("2024-02-29T21:00:00Z");
  assert.deepEqual(dashboardDates("7", now), {
    from: "2024-02-24",
    to: "2024-03-01",
  });
  assert.deepEqual(dashboardDates("1", now), {
    from: "2024-03-01",
    to: "2024-03-01",
  });
  assert.equal(dashboardDates("367", now), null);
});

test("ranked channel sales keep exact minor units and fill only reconciled days in each currency", () => {
  const kes = {
    currency: "KES",
    gross: "0.01",
    collected: "0.01",
    balance: "0.00",
    refunded: "0.00",
  };
  const trade = {
    ...kes,
    gross: "90071992547409.99",
    balance: "90071992547409.98",
  };
  const usd = { ...kes, currency: "USD" };
  const report = {
    from: "2024-02-27T21:00:00.000Z",
    to: "2024-03-01T21:00:00.000Z",
    rows: [
      { ...kes, channel: "POS", orderCount: 1 },
      { ...trade, channel: "TRADE", orderCount: 2 },
      { ...usd, channel: "ONLINE", orderCount: 1 },
    ],
    daily: [
      { ...trade, date: "2024-02-28" },
      { ...usd, date: "2024-02-29" },
      { ...kes, date: "2024-03-01" },
    ],
    previous: { rows: [usd] },
  };
  const [local, foreign] = currencySales(report);
  assert.equal(local.gross, "90071992547410.00");
  assert.equal(local.collected, "0.02");
  assert.equal(local.previous, undefined);
  assert.deepEqual(
    local.channels.map((row) => row.channel),
    ["TRADE", "POS"],
  );
  assert.deepEqual(
    local.days?.map(({ date, gross }) => [date, gross]),
    [
      ["2024-02-28", trade.gross],
      ["2024-02-29", "0.00"],
      ["2024-03-01", "0.01"],
    ],
  );
  assert.equal(foreign.gross, "0.01");
  assert.equal(foreign.previous, usd);
  assert.equal(
    currencySales({ ...report, daily: [report.daily[0]] })[0].days,
    null,
  );
  assert.deepEqual(currencySales({ ...report, rows: [], daily: [] }), []);
});

test("deltas distinguish a zero baseline, no change, and a small nonzero move", () => {
  assert.equal(change("1.00", "0.00"), null);
  assert.equal(change("0.00", "0.00"), "0%");
  assert.equal(change("1.00", "3.00"), "66.7%");
  assert.equal(change("1000.01", "1000.00"), "<0.1%");
});

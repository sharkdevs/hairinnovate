import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  nairobiParts,
  orderTone,
  owes,
  pageRange,
  paymentTone,
} from "../../apps/erp/lib/order-display";
import {
  copyNote,
  pageState,
  pruneSelection,
  referenceList,
  selectionLabel,
  sumDecimals,
  toggleOne,
  togglePage,
  totalsByCurrency,
  type Selectable,
} from "../../apps/erp/lib/order-selection";

const row = (
  id: string,
  currency: string,
  total: string,
  paid: string,
  balance: string,
): Selectable => ({
  id,
  orderNumber: `HI-${id.padStart(24, "0")}`,
  currency,
  total,
  paid,
  balance,
});

test("page and row selection toggles, tri-state and drops rows that left the list", () => {
  const ids = ["a", "b", "c"];
  const none = new Set<string>();
  assert.equal(pageState(none, ids), "none");
  assert.equal(pageState(none, []), "none");
  const one = toggleOne(none, "b");
  assert.deepEqual([...one], ["b"]);
  assert.equal(pageState(one, ids), "some");
  assert.deepEqual([...toggleOne(one, "b")], []);
  // Select page from a partial selection takes the whole page; a second use clears exactly that page.
  const all = togglePage(one, ids);
  assert.equal(pageState(all, ids), "all");
  const cleared = togglePage(new Set([...all, "elsewhere"]), ids);
  assert.deepEqual([...cleared], ["elsewhere"]);
  // Reset on change: only rows still listed stay selected, and an unchanged set is returned as is.
  assert.deepEqual([...pruneSelection(all, ["b", "z"])], ["b"]);
  assert.equal(pruneSelection(all, ids), all);
  assert.equal(none.size, 0, "inputs are never mutated");
});

test("checked totals add exact decimals per currency and never mix currencies", () => {
  assert.equal(sumDecimals(["0.1", "0.2"]), "0.30");
  assert.equal(sumDecimals(["1000", "55.5", "0.25"]), "1055.75");
  assert.equal(sumDecimals(["10.00", "-2.50"]), "7.50");
  assert.equal(sumDecimals(["-0.40", "0.10"]), "-0.30");
  assert.equal(sumDecimals(["0.001", "0.002"]), "0.003");
  assert.equal(sumDecimals([]), "0.00");
  assert.equal(sumDecimals(["12.00", "NaN"]), null);
  assert.deepEqual(
    totalsByCurrency([
      row("1", "KES", "100.50", "100.50", "0.00"),
      row("2", "USD", "9.99", "0.00", "9.99"),
      row("3", "KES", "77.00", "50.25", "26.75"),
    ]),
    [
      {
        currency: "KES",
        orders: 2,
        total: "177.50",
        paid: "150.75",
        balance: "26.75",
      },
      {
        currency: "USD",
        orders: 1,
        total: "9.99",
        paid: "0.00",
        balance: "9.99",
      },
    ],
  );
  assert.deepEqual(totalsByCurrency([]), []);
});

test("copied references keep the listed order and the feedback names what happened", () => {
  const rows = [row("2", "KES", "1", "1", "0"), row("1", "KES", "1", "1", "0")];
  assert.equal(
    referenceList(rows),
    `HI-${"2".padStart(24, "0")}\nHI-${"1".padStart(24, "0")}`,
  );
  assert.equal(selectionLabel(1), "1 order selected");
  assert.equal(selectionLabel(4), "4 orders selected");
  assert.equal(copyNote(1, true), "Copied 1 order reference.");
  assert.equal(copyNote(3, true), "Copied 3 order references.");
  assert.match(copyNote(3, false), /^Could not copy\./);
});

test("status tones, owed amounts, Nairobi times and paging ranges", () => {
  assert.equal(orderTone("COMPLETED"), "good");
  assert.equal(orderTone("PENDING_PAYMENT"), "warn");
  assert.equal(orderTone("CANCELLED"), "bad");
  assert.equal(orderTone("SHIPPED"), "info");
  assert.equal(orderTone("SOMETHING_NEW"), "neutral");
  assert.equal(paymentTone("SUCCEEDED"), "good");
  assert.equal(paymentTone("PARTIALLY_PAID"), "warn");
  assert.equal(paymentTone("FAILED"), "bad");
  assert.equal(owes("26.75"), true);
  assert.equal(owes("0.00"), false);
  assert.equal(owes("0"), false);
  assert.equal(owes("-5.00"), false);
  // 23:30 UTC on 31 Dec is already 1 Jan in Nairobi (UTC+3).
  const { date, time } = nairobiParts("2024-12-31T23:30:00.000Z");
  assert.match(date, /^1 Jan 2025$/);
  assert.match(time, /^0?2:30(\s?am)?$/i);
  assert.deepEqual(pageRange(0, 30), { page: 1, from: 1, to: 30 });
  assert.deepEqual(pageRange(60, 7), { page: 3, from: 61, to: 67 });
  assert.equal(pageRange(30, 0).from, 0);
});

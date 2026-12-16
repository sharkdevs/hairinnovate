import assert from "node:assert/strict";
import { test } from "node:test";
import {
  labelled,
  matchNote,
  withSelected,
} from "../../apps/erp/lib/customer-options";
import { readTradeLines } from "../../apps/erp/lib/trade-lines";

const form = (rows: [string, string, string][]) => {
  const f = new FormData();
  for (const [variantId, price, minimum] of rows) {
    f.append("variantId", variantId);
    f.append("price", price);
    f.append("minimum", minimum);
  }
  return f;
};

test("contact labels show the phone only where names collide", () => {
  assert.deepEqual(
    labelled([
      { id: "1", name: "Amina", phone: "+254700000001" },
      { id: "2", name: "Amina", phone: "+254700000002" },
      { id: "3", name: "Brian", phone: "+254700000003" },
    ]),
    [
      { id: "1", name: "Amina · +254700000001" },
      { id: "2", name: "Amina · +254700000002" },
      { id: "3", name: "Brian" },
    ],
  );
});

test("a chosen contact survives a later search that no longer lists them", () => {
  const chosen = { id: "9", name: "Older" };
  assert.deepEqual(
    withSelected([{ id: "1", name: "New" }], chosen).map((p) => p.id),
    ["9", "1"],
  );
  assert.deepEqual(
    withSelected([chosen, { id: "1", name: "New" }], chosen).map((p) => p.id),
    ["9", "1"],
  );
  assert.deepEqual(withSelected([{ id: "1", name: "New" }]), [
    { id: "1", name: "New" },
  ]);
});

test("search notes say how many contacts matched and when to narrow", () => {
  assert.match(matchNote(0, 0, false), /No contact matches/);
  assert.equal(matchNote(3, 3, false), "Showing 3 of 3 matches.");
  assert.match(matchNote(40, 20, true), /Narrow the search/);
});

test("trade lines are read back by position and every SKU line must be complete", () => {
  assert.deepEqual(
    readTradeLines(
      form([
        ["a", "40.00", "2"],
        ["b", "55.5", "5"],
      ]),
    ),
    [
      { variantId: "a", price: "40.00", minimumQuantity: 2 },
      { variantId: "b", price: "55.5", minimumQuantity: 5 },
    ],
  );
  for (const rows of [
    [["", "40.00", "2"]],
    [["a", "0", "2"]],
    [["a", "0.00", "2"]],
    [["a", "040", "2"]],
    [["a", "40.001", "2"]],
    [["a", "-1", "2"]],
    [["a", "40", "0"]],
    [["a", "40", "1.5"]],
    [["a", "40", "10001"]],
    [["a", "40", ""]],
  ] as [string, string, string][][])
    assert.equal(readTradeLines(form(rows)), undefined, JSON.stringify(rows));
  assert.equal(readTradeLines(new FormData()), undefined);
  const uneven = form([["a", "40", "2"]]);
  uneven.append("price", "9");
  assert.equal(readTradeLines(uneven), undefined);
  assert.equal(
    readTradeLines(
      form(
        Array.from(
          { length: 101 },
          () => ["a", "1", "1"] as [string, string, string],
        ),
      ),
    ),
    undefined,
  );
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { shownVariant } from "../../apps/erp/app/(desk)/catalogue/shown-variant";
import { removeFilter } from "../../apps/erp/components/merchandise-filters";

test("the catalogue shows the searched SKU, even if inactive, or the first active option", () => {
  const sample = { sku: "SYN-01", active: false };
  const retail = { sku: "SYN-010", active: true };
  const variants = [sample, retail];
  assert.equal(shownVariant(variants, ""), retail);
  assert.equal(shownVariant(variants, "syn-01"), sample);
  assert.equal(shownVariant(variants, "010"), retail);
  assert.equal(shownVariant([sample], "sample"), sample);
  assert.equal(shownVariant([], "draft"), undefined);
});

test("removing a filter resets only affected pages and leaves the original pager intact", () => {
  const params = new URLSearchParams(
    "q=A%26B&lowStock=true&balances=3&receipts=2",
  );
  assert.equal(
    removeFilter("/inventory", params, "lowStock", ["balances"]),
    "/inventory?q=A%26B&receipts=2",
  );
  assert.equal(params.get("balances"), "3");
  assert.equal(params.get("lowStock"), "true");
  assert.equal(
    removeFilter("/catalogue", new URLSearchParams("q=piece&page=2"), "q"),
    "/catalogue",
  );
});

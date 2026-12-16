import assert from "node:assert/strict";
import { test } from "node:test";
import {
  changedSpecification,
  specificationRows,
} from "../../apps/erp/lib/specification";

// PostgreSQL jsonb does not keep the entered key order; it returns shorter keys first, then bytewise.
const asStored = (spec: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(spec).sort(
      ([a], [b]) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0),
    ),
  );
const reversed = (spec: Record<string, string>) =>
  Object.fromEntries(Object.entries(spec).reverse());
const original = {
  style: "Bob",
  hairType: "Human hair",
  length: "14 inches",
  texture: "Straight",
  color: "1B",
  cap: "Glueless",
  lace: "HD lace",
};

test("the specification change is listed in form order whatever order the database returns", () => {
  const revised = {
    ...original,
    texture: "Body wave",
    lace: "Swiss lace front",
  };
  assert.deepEqual(Object.keys(asStored(revised)).slice(0, 2), ["cap", "lace"]);
  for (const store of [asStored, reversed, (s: typeof original) => s])
    assert.deepEqual(changedSpecification(store(revised), store(original)), [
      "Texture",
      "Lace preference",
    ]);
  // The list follows the rows it describes.
  const rows = specificationRows(asStored(revised)).map((r) => r.label);
  assert.deepEqual(
    rows.filter((label) => ["Lace preference", "Texture"].includes(label)),
    ["Texture", "Lace preference"],
  );
});

test("added, revised and removed preferences are all listed in form order, and unknown keys come last", () => {
  const before = asStored({
    lace: "HD lace",
    texture: "Straight",
    cap: "Glueless",
    zeta: "old",
  });
  const after = asStored({
    lace: "HD lace",
    texture: "Body wave",
    color: "1B",
    alpha: "new",
  });
  assert.deepEqual(changedSpecification(after, before), [
    "Texture",
    "Colour",
    "Cap preference",
    "alpha",
    "zeta",
  ]);
  assert.deepEqual(changedSpecification(after, reversed(before)), [
    "Texture",
    "Colour",
    "Cap preference",
    "alpha",
    "zeta",
  ]);
  assert.deepEqual(changedSpecification(asStored(original), original), []);
  assert.deepEqual(changedSpecification(null, undefined), []);
  assert.deepEqual(changedSpecification({ cap: "" }, null), []);
});

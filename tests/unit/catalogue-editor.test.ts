import assert from "node:assert/strict";
import { test } from "node:test";
import { readProductRows } from "../../apps/erp/lib/catalogue-rows";

function editor() {
  const form = new FormData();
  form.set("published", "on");
  for (const row of ["0", "3"]) {
    form.append("variantRow", row);
    form.set(`sku-${row}`, `SYN-${row}`);
    form.set(`price-${row}`, "24.50");
    form.set(`currency-${row}`, "KES");
    form.set(`active-${row}`, "on");
    form.set(`attributes-${row}`, "Texture: Wave\nLength: 18 in");
  }
  form.append("mediaRow", "2");
  form.set("url-2", "/illustrations/wave.svg");
  form.set("alt-2", "Wave illustration");
  return form;
}

test("corrections target stable fields and the visible row after removals", () => {
  const form = editor();
  for (const [field, value, expected] of [
    ["attributes-3", "Length 18", /Option 2.*Name: value/i],
    ["attributes-3", "Length: 12\nLength: 18", /Option 2.*unique/i],
    ["price-3", "0.00", /Option 2.*positive/i],
    ["url-2", "http://example.test/sample", /Image 1.*HTTPS/i],
    ["alt-2", "   ", /Image 1.*alternative text/i],
  ] as const) {
    const original = form.get(field);
    assert.equal(typeof original, "string");
    form.set(field, value);
    const rejected = readProductRows(form, true);
    assert.ok("error" in rejected);
    assert.equal(rejected.field, field);
    assert.match(rejected.error, expected);
    form.set(field, String(original));
  }
  form.delete("active-3");
  form.set("price-3", "0.00");
  const corrected = readProductRows(form, true);
  assert.ok("variants" in corrected);
  assert.deepEqual(corrected.media, [
    { url: "/illustrations/wave.svg", alt: "Wave illustration" },
  ]);
  assert.deepEqual(
    corrected.variants.map((v) => [
      v.sku,
      v.price,
      v.active,
      v.attributes.Length,
    ]),
    [
      ["SYN-0", "24.50", true, "18 in"],
      ["SYN-3", "0.00", false, "18 in"],
    ],
  );
  form.delete("active-0");
  const inactive = readProductRows(form, true);
  assert.ok("error" in inactive);
  assert.match(inactive.error, /activate at least one/i);
});

test("draft prices can be zero; unpriced editors cannot add or reprice options", () => {
  const form = editor();
  form.delete("published");
  form.set("price-0", "0");
  assert.ok("variants" in readProductRows(form, true));
  assert.ok("error" in readProductRows(form, false));
  form.set("id-0", "existing-a");
  form.set("id-3", "existing-b");
  const update = readProductRows(form, false);
  assert.ok("variants" in update);
  for (const option of update.variants) {
    assert.ok(!("price" in option));
    assert.ok(!("currency" in option));
  }
});

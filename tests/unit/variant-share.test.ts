import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  initialChoice,
  shareText,
} from "../../apps/storefront/lib/variant-sharing";

const first = {
  id: "first",
  sku: "SYN-A",
  price: "30.00",
  currency: "KES",
  available: 2,
  attributes: { Texture: "Straight", Length: "10 in" },
  revision: "a",
};
const second = {
  ...first,
  id: "second",
  sku: "SYN-B",
  revision: "b",
  attributes: { Texture: "Curly", Length: "18 in" },
};
test("shared variant wins over texture suggestions; missing, changed and sold-out selections never select a substitute", () => {
  const options = [first, second];
  assert.equal(
    initialChoice(options, { variant: "second", v: "b", texture: "Straight" })
      .id,
    second.id,
  );
  for (const variant of ["other", "", ["first", "second"]])
    assert.deepEqual(initialChoice(options, { variant }).id, undefined);
  assert.match(
    initialChoice(options, { variant: "second", v: "a" }).notice,
    /changed/i,
  );
  assert.equal(
    initialChoice(options, { variant: "second", v: "a" }).id,
    undefined,
  );
  const sold = initialChoice([first, { ...second, available: 0 }], {
    variant: "second",
    v: "b",
  });
  assert.equal(sold.id, "second");
  assert.match(sold.notice, /unavailable/i);
});
test("the public enquiry contains only the named option and clean selection URL", () => {
  const { link, enquiry } = shareText(
    "http://localhost:3100/shop/old?private=secret#bag",
    "sample-wig",
    "Sample wig",
    second,
  );
  assert.equal(
    link,
    "http://localhost:3100/shop/sample-wig?variant=second&v=b",
  );
  assert.match(enquiry, /Sample wig.*Texture: Curly.*Length: 18 in.*SYN-B/s);
  assert.ok(enquiry.endsWith(link));
  assert.doesNotMatch(enquiry, /private|secret|#bag/);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cataloguePlan,
  checkReplay,
  internalSku,
  localTarget,
  requireEncoding,
} from "../../prisma/catalogue-plan";

const batchId = "ba0accf7-51ec-42e1-9b32-547077e75b96";
const sourceSha256 = "f".repeat(64);
const photo = {
  startRow: 12,
  url: `/photos/merchant/${"a".repeat(64)}.webp`,
  alt: "Synthetic swatch, front view",
};
const product = {
  name: "Test swatch",
  slug: "test-swatch",
  category: { name: "Swatches", slug: "swatches" },
  description: "Compare two sample lengths.",
  startRow: 12,
  disposition: "publish",
  variants: [12, 13].map((row) => ({
    row,
    sku: internalSku(batchId, row),
    priceKes: "12.30",
    quantity: 3,
    attributes: { Length: `${row} cm`, Colour: "Ivory" },
  })),
};
const batch = {
  batchId,
  sourceSha256,
  snapshotDate: "2025-02-01",
  products: [product],
};
const prepare = (input: unknown = batch, photos: unknown = [photo]) =>
  cataloguePlan(input, photos, "FIXTURE");

test("import preserves exact retail decimals and attributes and joins reviewed media by source group", () => {
  const plan = prepare();
  const [first, second] = plan.products[0]!.variants;
  assert.equal(first!.priceKes, "12.30");
  assert.match(first!.sku, /^HI-[A-F0-9]{12}$/);
  assert.notEqual(first!.sku, second!.sku);
  assert.deepEqual(plan.products[0]!.media, [
    { url: photo.url, alt: photo.alt },
  ]);
  assert.deepEqual(plan.products[0]!.attributes, [
    { name: "Length", values: ["12 cm", "13 cm"] },
    { name: "Colour", values: ["Ivory"] },
  ]);
  assert.equal(plan.ready, true);
  assert.equal(
    prepare({ ...batch, products: [{ ...product, disposition: "draft" }] }, [])
      .ready,
    true,
  );
  assert.equal(prepare(batch, []).ready, false);
});

test("rejects ambiguous rows, extra columns, untrusted paths and invalid quantities or prices", () => {
  for (const change of [
    { priceKes: 12 },
    { priceKes: "0.00" },
    { priceKes: "1.123" },
    { priceKes: "1e1" },
    { quantity: -1 },
    { quantity: 1.2 },
    { sku: "UNRELATED" },
    { cost: "1" },
    { attributes: { Colour: "\uFFFD" } },
    { attributes: { Colour: " " } },
  ]) {
    const variant = { ...product.variants[0], ...change };
    assert.throws(() =>
      prepare({ ...batch, products: [{ ...product, variants: [variant] }] }),
    );
  }
  assert.throws(() => prepare({ ...batch, products: [product, product] }));
  assert.throws(() =>
    prepare({
      ...batch,
      products: [{ ...product, variants: [product.variants[1]] }],
    }),
  );
  for (const change of [
    { startRow: 13 },
    { url: "https://example.test/image.webp" },
    { url: photo.url.toUpperCase() },
    { alt: "   " },
  ]) {
    assert.throws(() => prepare(batch, [{ ...photo, ...change }]));
  }
  assert.throws(() => prepare(batch, [photo, photo]));
});

test("a replay is a no-op even after subsequent edits, but altered inputs cannot reuse the receipt", () => {
  const plan = prepare();
  const receipt = {
    id: batchId,
    key: sourceSha256,
    response: { digest: plan.digest },
  };
  assert.equal(checkReplay(plan, null), false);
  assert.equal(checkReplay(prepare(), receipt), true);
  assert.throws(() =>
    checkReplay(prepare({ ...batch, snapshotDate: "2025-02-02" }), receipt),
  );
  assert.throws(() =>
    checkReplay(prepare(batch, [{ ...photo, alt: "Changed" }]), receipt),
  );
  assert.throws(() =>
    checkReplay(cataloguePlan(batch, [photo], "OTHER"), receipt),
  );
  assert.throws(() => checkReplay(plan, { ...receipt, id: "other" }));
});

test("only loopback local imports are allowed; never coerce unsupported labels", () => {
  const env = {
    APP_ENV: "local",
    DATABASE_URL: "postgresql://127.0.0.1:55434/hair_merchant",
  };
  assert.equal(localTarget(env), env.DATABASE_URL);
  for (const change of [
    { APP_ENV: "test" },
    { NODE_ENV: "production" },
    { DATABASE_URL: "postgresql://example.test/hair_merchant" },
    { DATABASE_URL: "postgresql://127.0.0.1/hair_local" },
    { DATABASE_URL: "postgresql://localhost/hair_test" },
    { DATABASE_URL: env.DATABASE_URL + "?host=example.test" },
  ])
    assert.throws(() => localTarget({ ...env, ...change }));
  requireEncoding("WIN1252", "Café – crème");
  requireEncoding("UTF8", "Ivory 白");
  assert.throws(() => requireEncoding("WIN1252", "Ivory 白"));
});

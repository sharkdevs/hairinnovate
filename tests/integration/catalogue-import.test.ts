import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { test } from "node:test";
import { PrismaClient } from "@prisma/client";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { internalSku } from "../../prisma/catalogue-plan";
import { importCatalogue } from "../../prisma/import-catalogue";
import { postMovement } from "../../apps/api/src/inventory/ledger";

test("a local intake is read-only until approved and cannot overwrite later edits or receive stock twice", async () => {
  assertTestEnvironment(process.env);
  const db = new PrismaClient();
  try {
    const batchId = randomUUID();
    const key = `fixture-${batchId}`;
    const category = { slug: key, name: key };
    const sku = internalSku(batchId, 2);
    const product = {
      startRow: 2,
      name: key,
      slug: key,
      category,
      disposition: "publish",
      description: "Synthetic accessory",
      variants: [
        {
          row: 2,
          sku,
          priceKes: "17.45",
          quantity: 5,
          attributes: { Colour: "Blue" },
        },
      ],
    };
    const draft = {
      ...product,
      name: `Private ${key}`,
      slug: `private-${key}`,
      startRow: 3,
      disposition: "draft",
      variants: [
        { ...product.variants[0]!, row: 3, sku: internalSku(batchId, 3) },
      ],
    };
    const batch = {
      batchId,
      sourceSha256: randomBytes(32).toString("hex"),
      snapshotDate: "2025-02-01",
      products: [product, draft],
    };
    const media = [
      {
        startRow: 2,
        url: `/photos/merchant/${randomBytes(32).toString("hex")}.webp`,
        alt: "Blue test accessory",
      },
    ];
    const location = await db.location.findUniqueOrThrow({
      where: { code: "NBO-SHOP" },
    });
    const actor = await db.user.findUniqueOrThrow({
      where: { email: "manager@example.test" },
      select: { id: true },
    });
    const run = (
      approval?: string,
      input: unknown = batch,
      email = "manager@example.test",
    ) => importCatalogue(db, input, media, location.code, email, approval);
    const find = () => db.product.findUnique({ where: { slug: key } });
    await assert.rejects(
      run(undefined, batch, "sales@example.test"),
      /permission/,
    );
    const preview = await run();
    assert.equal(preview.status, "ready");
    assert.equal(await find(), null);
    await assert.rejects(run("incorrect"), /approval/);
    const conflict = `research-${batchId}`;
    await db.researchLead.create({
      data: {
        sourceKey: conflict,
        kind: "PRODUCT",
        sourceUrl: "https://example.test/synthetic",
        observations: { name: "Synthetic observation" },
      },
    });
    await assert.rejects(
      run(undefined, {
        ...batch,
        products: [product, { ...draft, slug: conflict }],
      }),
      /Research identity/,
    );
    assert.equal(await db.idempotencyKey.count({ where: { id: batchId } }), 0);
    assert.equal((await run(preview.digest)).status, "created");
    const other = randomUUID();
    await assert.rejects(
      run(undefined, {
        ...batch,
        batchId: other,
        sourceSha256: randomBytes(32).toString("hex"),
        products: [
          {
            ...product,
            name: product.name.toUpperCase(),
            slug: `other-${key}`,
            variants: [{ ...product.variants[0]!, sku: internalSku(other, 2) }],
          },
        ],
      }),
      /Existing product/,
    );
    const held = await db.productVariant.findUniqueOrThrow({
      where: { sku: internalSku(batchId, 3) },
      include: { product: true, balances: true, movements: true },
    });
    assert.equal(held.active, false);
    assert.equal(held.product.published, false);
    assert.equal(held.price.toFixed(2), "17.45");
    assert.deepEqual(held.balances, []);
    assert.deepEqual(held.movements, []);
    const variant = await db.productVariant.findUniqueOrThrow({
      where: { sku },
      include: {
        product: { include: { media: true, attributes: true } },
        balances: true,
      },
    });
    assert.equal(variant.price.toFixed(2), "17.45");
    assert.equal(variant.balances[0]!.onHand, 5);
    assert.equal(variant.product.media[0]!.url, media[0]!.url);
    assert.deepEqual(variant.product.attributes[0]!.values, ["Blue"]);
    await db.product.update({
      where: { slug: key },
      data: { published: false, name: "Edited", slug: `edited-${key}` },
    });
    await db.productVariant.update({
      where: { sku },
      data: { price: "22", sku: `EDIT-${key}` },
    });
    await db.$transaction((tx) =>
      postMovement(tx, {
        variantId: variant.id,
        locationId: location.id,
        quantityDelta: -1,
        actorId: actor.id,
        reason: "Synthetic correction",
        type: "ADJUSTMENT",
        referenceId: randomUUID(),
      }),
    );
    assert.equal((await run(preview.digest)).status, "replay");
    await assert.rejects(
      run(undefined, { ...batch, snapshotDate: "2025-02-02" }),
      /Conflicting/,
    );
    assert.equal(await find(), null);
    const after = await db.productVariant.findUniqueOrThrow({
      where: { id: variant.id },
      include: { product: true, balances: true, movements: true },
    });
    assert.equal(after.price.toFixed(2), "22.00");
    assert.equal(after.product.published, false);
    assert.equal(after.product.name, "Edited");
    assert.equal(after.balances[0]!.onHand, 4);
    assert.equal(after.movements.filter((m) => m.type === "OPENING").length, 1);
    assert.equal(
      await db.auditEvent.count({
        where: { entityId: batchId, action: "CatalogueImported" },
      }),
      1,
    );
    assert.equal(
      await db.outboxEvent.count({
        where: { aggregateId: variant.productId, type: "ProductPublished" },
      }),
      1,
    );
  } finally {
    await db.$disconnect();
  }
});

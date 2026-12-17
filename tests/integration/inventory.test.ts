import "reflect-metadata";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { after, before, test } from "node:test";
import { Module } from "@nestjs/common";
import { APP_GUARD, NestFactory } from "@nestjs/core";
import { DatabaseModule, Db } from "../../apps/api/src/db";
import { StaffGuard } from "../../apps/api/src/auth/access";
import { tokenHash } from "../../apps/api/src/auth/password";
import {
  InventoryController,
  InventoryModule,
  ProcurementController,
} from "../../apps/api/src/inventory/inventory.module";
import {
  commitReservation,
  expireReservations,
  postMovement,
  releaseReservation,
  reserve,
} from "../../apps/api/src/inventory/ledger";
import { reconciliation } from "../../apps/api/src/inventory/reconciliation";

@Module({
  imports: [DatabaseModule, InventoryModule],
  providers: [{ provide: APP_GUARD, useClass: StaffGuard }],
})
class InventoryTestApp {}

const db = new Db({ transactionOptions: { maxWait: 15_000, timeout: 15_000 } });
const inventory = new InventoryController(db);
const procurement = new ProcurementController(db);
let branchId: string,
  locationId: string,
  secondaryLocation: string,
  actorId: string,
  productId: string;
let foreignLocation: string;
const staff = (permissions: string[] = []) => ({
  id: actorId,
  branchId,
  permissions,
});

before(async () => {
  assertTestEnvironment(process.env);
  const key = randomUUID();
  const org = await db.organisation.create({
    data: { name: "Synthetic inventory organisation", code: `ORG-${key}` },
  });
  const branch = await db.branch.create({
    data: {
      organisationId: org.id,
      name: "Synthetic branch",
      code: `BR-${key}`,
    },
  });
  branchId = branch.id;
  const outside = await db.branch.create({
    data: { organisationId: org.id, name: "Other branch", code: `BR2-${key}` },
  });
  for (const [prefix, branch, set] of [
    [
      "A",
      branchId,
      (id: string) => {
        locationId = id;
      },
    ],
    [
      "B",
      branchId,
      (id: string) => {
        secondaryLocation = id;
      },
    ],
    [
      "C",
      outside.id,
      (id: string) => {
        foreignLocation = id;
      },
    ],
  ] as const) {
    set(
      (
        await db.location.create({
          data: {
            branchId: branch,
            name: `Synthetic ${prefix}`,
            code: `${prefix}-${key}`,
          },
        })
      ).id,
    );
  }
  actorId = (
    await db.user.create({
      data: {
        name: "Inventory tester",
        email: `inventory-${key}@example.invalid`,
        passwordHash: "no-login",
        branchId,
      },
    })
  ).id;
  const category = await db.category.create({
    data: { slug: `inventory-${key}`, name: "Synthetic supplies" },
  });
  productId = (
    await db.product.create({
      data: {
        slug: `stock-${key}`,
        name: "Inventory test product",
        description: "Synthetic only",
        categoryId: category.id,
      },
    })
  ).id;
});
after(() => db.$disconnect());

async function stockFixture(units = 0) {
  const variant = await db.productVariant.create({
    data: { sku: `INV-${randomUUID()}`, productId, price: "9.25" },
  });
  const key = { variantId: variant.id, locationId, actorId };
  if (units)
    await db.$transaction((tx) =>
      postMovement(tx, {
        ...key,
        type: "OPENING",
        reason: "Synthetic opening stock",
        referenceId: randomUUID(),
        quantityDelta: units,
      }),
    );
  return key;
}

async function order() {
  return db.order.create({
    data: {
      orderNumber: `HI-${randomUUID()}`,
      branchId,
      locationId,
      channel: "ONLINE",
      status: "PENDING_PAYMENT",
      currency: "KES",
      subtotal: "9.25",
      total: "9.25",
    },
  });
}

test("a repeated adjustment posts once and an insufficient debit rolls back", async () => {
  const { variantId, locationId, actorId } = await stockFixture();
  const input = {
    variantId,
    locationId,
    actorId,
    quantityDelta: 2,
    reason: "Synthetic opening count",
    type: "ADJUSTMENT" as const,
    referenceId: randomUUID(),
  };
  const [a, b] = await Promise.all([
    db.$transaction((tx) => postMovement(tx, input)),
    db.$transaction((tx) => postMovement(tx, input)),
  ]);
  assert.equal(a.id, b.id);
  await assert.rejects(
    db.$transaction((tx) => postMovement(tx, { ...input, quantityDelta: 9 })),
    /conflict|reuse/i,
  );
  await assert.rejects(
    db.$transaction((tx) =>
      postMovement(tx, {
        ...input,
        referenceId: randomUUID(),
        quantityDelta: -3,
      }),
    ),
    /stock/i,
  );
  const balance = await db.inventoryBalance.findUniqueOrThrow({
    where: { variantId_locationId: { variantId, locationId } },
  });
  assert.equal(balance.onHand, 2);
  assert.equal(
    await db.inventoryMovement.count({ where: { variantId, locationId } }),
    1,
  );
});

test("only one order can hold the final unit; commit is idempotent and rollback preserves the hold", async () => {
  const { variantId } = await stockFixture(1);
  const [first, second] = await Promise.all([order(), order()]);
  const expiresAt = new Date(Date.now() + 600_000);
  const raced = await Promise.allSettled(
    [first, second].map((o) =>
      db.$transaction((tx) =>
        reserve(tx, {
          variantId,
          locationId,
          orderId: o.id,
          quantity: 1,
          expiresAt,
        }),
      ),
    ),
  );
  assert.equal(raced.filter((x) => x.status === "fulfilled").length, 1);
  const reservation = await db.stockReservation.findFirstOrThrow({
    where: { variantId },
  });
  const retry = await db.$transaction((tx) =>
    reserve(tx, {
      variantId,
      locationId,
      orderId: reservation.orderId,
      quantity: 1,
      expiresAt,
    }),
  );
  assert.equal(retry.id, reservation.id);
  await assert.rejects(
    db.$transaction(async (tx) => {
      await commitReservation(tx, reservation.id, actorId);
      throw new Error("Simulated order transaction rollback");
    }),
    /rollback/,
  );
  assert.equal(
    (
      await db.stockReservation.findUniqueOrThrow({
        where: { id: reservation.id },
      })
    ).status,
    "ACTIVE",
  );
  await Promise.all(
    [1, 2].map(() =>
      db.$transaction((tx) => commitReservation(tx, reservation.id, actorId)),
    ),
  );
  assert.equal(
    await db.inventoryMovement.count({
      where: { variantId, type: "SALE", actorId },
    }),
    1,
  );
  assert.equal(
    await db.stockReservationHistory.count({
      where: { reservationId: reservation.id },
    }),
    2,
  );
  await assert.rejects(
    db.$transaction((tx) => releaseReservation(tx, reservation.id)),
    /committed/i,
  );
  const [b] = (await inventory.reconcile(staff(), { variantId })).items;
  assert.ok(b?.matches && b.reserved === 0 && b.onHand === 0);
});

test("elapsed reservations cannot commit; competing expiry workers release once without a sale", async () => {
  const { variantId } = await stockFixture(2);
  const [one, two] = await Promise.all([order(), order()]);
  const expiresAt = new Date(Date.now() + 600_000);
  const reservations = [];
  for (const o of [one, two]) {
    reservations.push(
      await db.$transaction((tx) =>
        reserve(tx, {
          variantId,
          locationId,
          orderId: o.id,
          quantity: 1,
          expiresAt,
        }),
      ),
    );
  }
  const [due, cancelled] = reservations;
  await assert.rejects(
    db.$transaction((tx) => releaseReservation(tx, due!.id, true)),
    /not due/i,
  );
  await db.stockReservation.update({
    where: { id: due!.id },
    data: { expiresAt: new Date(0) },
  });
  await assert.rejects(
    db.$transaction((tx) => commitReservation(tx, due!.id)),
    /expired/i,
  );
  await Promise.all([
    expireReservations(db),
    expireReservations(db),
    db.$transaction((tx) => releaseReservation(tx, cancelled!.id)),
  ]);
  assert.equal(
    (await db.$transaction((tx) => releaseReservation(tx, due!.id))).status,
    "EXPIRED",
  );
  assert.equal(
    await db.stockReservationHistory.count({
      where: { reservationId: due!.id, status: "EXPIRED" },
    }),
    1,
  );
  assert.equal(
    await db.outboxEvent.count({
      where: { type: "StockReservationExpired", aggregateId: due!.id },
    }),
    1,
  );
  const [b] = (await inventory.reconcile(staff(), { variantId })).items;
  assert.ok(b?.matches && b.reserved === 0 && b.onHand === 2);
  assert.equal(
    await db.inventoryMovement.count({ where: { variantId, type: "SALE" } }),
    0,
  );
});

test("partial supplier receipts quarantine damage, retain shortages, and reject over-receipts atomically", async () => {
  const { variantId } = await stockFixture();
  const elevated = staff(["cost.read"]);
  const supplierInput = { name: `Synthetic supplier ${randomUUID()}` };
  await assert.rejects(
    procurement.supplier(elevated, supplierInput),
    /idempotency-key/i,
  );
  const supplier = await procurement.supplier(
    elevated,
    supplierInput,
    randomUUID(),
  );
  const poInput = {
    supplierId: supplier.id,
    locationId,
    lines: [{ variantId, quantity: 5, unitCost: "3.50" }],
  };
  assert.throws(
    () => procurement.purchaseOrder(staff(), poInput, randomUUID()),
    /cost/i,
  );
  await assert.rejects(
    procurement.purchaseOrder(elevated, poInput),
    /idempotency-key/i,
  );
  const po = await procurement.purchaseOrder(elevated, poInput, randomUUID());
  const choices = async () =>
    (await inventory.receiptOrders(staff(["inventory.receive"]), { variantId }))
      .items;
  assert.deepEqual(
    (await choices()).map((o) => o.id),
    [po.id],
  );
  const data = {
    locationId,
    supplierId: supplier.id,
    purchaseOrderId: po.id,
    deliveryReference: "DELIVERY-1",
    lines: [{ variantId, accepted: 2, damaged: 1, short: 2 }],
  };
  const key = randomUUID();
  const receipts = await Promise.all([
    inventory.receive(staff(), data, key),
    inventory.receive(staff(), data, key),
  ]);
  assert.equal(receipts[0].id, receipts[1].id);
  assert.equal((await choices())[0].lines[0].outstanding, 2);
  await assert.rejects(
    inventory.receive(
      staff(),
      { ...data, lines: [{ variantId, accepted: 1, damaged: 0, short: 0 }] },
      randomUUID(),
    ),
    /already exists/i,
  );
  await assert.rejects(
    inventory.receive(
      staff(),
      { ...data, locationId: secondaryLocation },
      randomUUID(),
    ),
    /matching purchase order/i,
  );
  const row = await db.goodsReceiptLine.findFirstOrThrow({
    where: { receiptId: receipts[0].id },
  });
  assert.equal(row.short, 2);
  assert.equal(row.unitCost?.toFixed(2), "3.50");
  const [order] = (await procurement.orders(staff(), {})).items.filter(
    (o) => o.id === po.id,
  );
  assert.equal(order?.status, "PARTIALLY_RECEIVED");
  assert.ok(order && !("unitCost" in order.lines[0]!));
  assert.equal(
    (await procurement.costs(elevated, po.id)).lines[0]?.unitCost,
    "3.50",
  );
  const [b] = (await inventory.list(staff(), { variantId })).items;
  assert.ok(b && b.onHand === 3 && b.unavailable === 1 && b.available === 2);
  assert.ok(
    !JSON.stringify(
      (await inventory.movements(staff(), { variantId })).items,
    ).includes("unitCost"),
  );
  const over = {
    ...data,
    deliveryReference: "DELIVERY-2",
    lines: [{ variantId, accepted: 3, damaged: 0, short: 0 }],
  };
  await assert.rejects(
    inventory.receive(staff(), over, randomUUID()),
    /outstanding/i,
  );
  assert.equal(
    await db.goodsReceipt.count({ where: { purchaseOrderId: po.id } }),
    1,
  );
  await assert.rejects(
    inventory.transfer(
      staff(),
      {
        fromLocationId: locationId,
        toLocationId: secondaryLocation,
        variantId,
        quantity: 3,
        reason: "Attempt to transfer quarantine",
      },
      randomUUID(),
    ),
    /stock/i,
  );
  assert.equal(await db.stockTransfer.count({ where: { variantId } }), 0);
  const correction = {
    variantId,
    locationId,
    bucket: "UNAVAILABLE",
    quantityDelta: -1,
    reason: "Damaged unit returned to supplier",
  };
  await inventory.adjust(staff(), correction, randomUUID());
  await assert.rejects(
    inventory.adjust(staff(), correction, randomUUID()),
    /stock/i,
  );
  const [corrected] = (await inventory.reconcile(staff(), { variantId })).items;
  assert.ok(
    corrected?.matches && corrected.unavailable === 0 && corrected.onHand === 2,
  );
  await inventory.receive(
    staff(),
    {
      ...over,
      lines: [{ ...over.lines[0]!, accepted: 2 }],
    },
    randomUUID(),
  );
  assert.equal(
    (await db.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } })).status,
    "RECEIVED",
  );
  assert.deepEqual(await choices(), []);
  await assert.rejects(
    inventory.receive(
      staff(),
      { ...data, deliveryReference: "STALE" },
      randomUUID(),
    ),
    /already received/i,
  );
  assert.deepEqual(await inventory.receive(staff(), data, key), receipts[0]);
  assert.equal(
    await db.goodsReceipt.count({ where: { purchaseOrderId: po.id } }),
    2,
  );
  assert.equal(
    await db.auditEvent.count({
      where: { action: "inventory.receive", entityId: receipts[0].id, actorId },
    }),
    1,
  );
});

test("removing a damaged unit lowers on-hand and unavailable together and leaves one audit event for the movement", async () => {
  const { variantId } = await stockFixture();
  const supplier = await procurement.supplier(
    staff(),
    { name: `Synthetic supplier ${randomUUID()}` },
    randomUUID(),
  );
  await inventory.receive(
    staff(),
    {
      locationId,
      supplierId: supplier.id,
      deliveryReference: "DAMAGED-1",
      lines: [{ variantId, accepted: 3, damaged: 1, short: 0 }],
    },
    randomUUID(),
  );
  const levels = async () => {
    const [row] = (await inventory.list(staff(), { variantId, locationId }))
      .items;
    return [row!.onHand, row!.unavailable, row!.available];
  };
  assert.deepEqual(await levels(), [4, 1, 3]);
  const reason = "Damaged unit returned to supplier";
  const removal = {
    variantId,
    locationId,
    bucket: "UNAVAILABLE",
    quantityDelta: -1,
    reason,
  };
  const key = randomUUID();
  const { id } = await inventory.adjust(staff(), removal, key);
  assert.equal((await inventory.adjust(staff(), removal, key)).id, id);
  assert.deepEqual(await levels(), [3, 0, 3]);
  const movement = await db.inventoryMovement.findUniqueOrThrow({
    where: { id },
  });
  assert.equal(movement.type, "ADJUSTMENT");
  assert.equal(movement.quantityDelta, -1);
  assert.equal(movement.unavailableDelta, -1);
  assert.equal(movement.reason, reason);
  assert.equal(movement.actorId, actorId);
  const audit = await db.auditEvent.findMany({ where: { entityId: id } });
  assert.equal(audit.length, 1);
  assert.equal(audit[0]!.action, "inventory.adjust");
  assert.equal(audit[0]!.entityType, "InventoryMovement");
  assert.equal(audit[0]!.actorId, actorId);
  assert.notEqual(movement.referenceId, id);
  assert.equal(
    await db.auditEvent.count({ where: { entityId: movement.referenceId } }),
    0,
  );
  const shown = (await inventory.movements(staff(), { variantId })).items.find(
    (m) => m.id === id,
  );
  assert.equal(shown?.type, "ADJUSTMENT");
  assert.equal(shown?.unavailableDelta, -1);
  assert.equal(shown?.reason, reason);
  assert.equal(shown?.actorName, "Inventory tester");

  const snapshot = async () => [
    await levels(),
    await db.inventoryMovement.count({ where: { variantId } }),
    await db.auditEvent.count({
      where: { action: "inventory.adjust", actorId },
    }),
    await db.inventoryCommand.count({
      where: { actorId, operation: "inventory.adjust" },
    }),
  ];
  const settled = await snapshot();
  const attempt = (change: Record<string, unknown>) =>
    inventory.adjust(staff(), { ...removal, ...change }, randomUUID());
  for (const change of [
    { bucket: "SOLD" },
    { reason: " " },
    { quantityDelta: 0 },
    { quantityDelta: 0.5 },
  ])
    assert.throws(() => attempt(change), /invalid/i);
  await assert.rejects(attempt({}), /stock/i);
  await assert.rejects(attempt({ locationId: foreignLocation }), /location/i);
  await assert.rejects(inventory.adjust(staff(), removal), /idempotency-key/i);
  assert.deepEqual(await snapshot(), settled);

  const plain = await inventory.adjust(
    staff(),
    { variantId, locationId, quantityDelta: -1, reason: "Synthetic shrinkage" },
    randomUUID(),
  );
  assert.deepEqual(await levels(), [2, 0, 2]);
  assert.equal(
    (await db.inventoryMovement.findUniqueOrThrow({ where: { id: plain.id } }))
      .unavailableDelta,
    0,
  );
  assert.ok(
    (await inventory.reconcile(staff(), { variantId })).items.every(
      (b) => b.matches,
    ),
  );
});

test("transfers pair movements, counts check their expected balance, and branch scope covers both ends", async () => {
  const { variantId } = await stockFixture(4);
  const transfer = {
    fromLocationId: locationId,
    toLocationId: secondaryLocation,
    variantId,
    quantity: 3,
    reason: "Replenish counter",
  };
  await assert.rejects(
    inventory.transfer(
      staff(),
      { ...transfer, toLocationId: foreignLocation },
      randomUUID(),
    ),
    /location/i,
  );
  await assert.rejects(
    inventory.adjust(
      staff(),
      {
        variantId,
        locationId: foreignLocation,
        quantityDelta: 1,
        reason: "Out of scope",
      },
      randomUUID(),
    ),
    /location/i,
  );
  assert.throws(
    () =>
      inventory.adjust(
        staff(),
        {
          locationId,
          variantId,
          quantityDelta: -1,
          reason: " ",
        },
        randomUUID(),
      ),
    /invalid/i,
  );
  const moved = await inventory.transfer(staff(), transfer, randomUUID());
  const pair = await db.inventoryMovement.findMany({
    where: { referenceId: moved.id },
    orderBy: { quantityDelta: "asc" },
  });
  assert.deepEqual(
    pair.map((m) => [m.locationId, m.quantityDelta, m.actorId]),
    [
      [locationId, -3, actorId],
      [secondaryLocation, 3, actorId],
    ],
  );
  const count = {
    locationId: secondaryLocation,
    reason: "Verified recount",
    lines: [{ variantId, expectedOnHand: 2, countedOnHand: 2 }],
  };
  await assert.rejects(
    inventory.count(staff(), count, randomUUID()),
    /recount/i,
  );
  count.lines[0]!.expectedOnHand = 3;
  const counted = await inventory.count(staff(), count, randomUUID());
  assert.equal(
    (
      await db.inventoryMovement.findFirstOrThrow({
        where: { referenceId: counted.id },
      })
    ).quantityDelta,
    -1,
  );
  const report = await inventory.reconcile(staff(), { variantId });
  assert.equal(report.items.length, 2);
  assert.ok(report.items.every((x) => x.matches));
  const rollback = new Error("Rollback synthetic drift");
  await assert.rejects(
    db.$transaction(async (tx) => {
      await tx.inventoryBalance.update({
        where: { variantId_locationId: { variantId, locationId } },
        data: { onHand: { increment: 1 } },
      });
      assert.equal(
        (
          await reconciliation(tx, branchId, {
            variantId,
            locationId,
            limit: 50,
            offset: 0,
          })
        ).items[0]?.matches,
        false,
      );
      throw rollback;
    }),
    (e) => e === rollback,
  );
  assert.equal(
    (
      await inventory.list(
        { ...staff(), branchId: randomUUID() },
        { variantId },
      )
    ).items.length,
    0,
  );
});

test("registers page the filtered branch, including a later mismatch and an unstocked variant", async () => {
  const prefix = `PAGE_${randomUUID()}`;
  const [a, b, c] = await Promise.all(
    ["A", "B", "C"].map((suffix) =>
      db.productVariant.create({
        data: { productId, sku: `${prefix}-${suffix}`, price: "8.00" },
      }),
    ),
  );
  for (const [variantId, site] of [
    [a.id, locationId],
    [b.id, locationId],
    [b.id, secondaryLocation],
    [a.id, foreignLocation],
  ]) {
    await db.$transaction((tx) =>
      postMovement(tx, {
        variantId,
        locationId: site,
        actorId,
        type: "OPENING",
        quantityDelta: 4,
        reason: "Page sample",
        referenceId: randomUUID(),
      }),
    );
  }
  const query = { q: prefix.toLowerCase(), locationId, limit: 1 };
  for (const read of [
    (q: unknown) => inventory.list(staff(), q),
    (q: unknown) => inventory.movements(staff(), q),
    (q: unknown) => inventory.reconcile(staff(), q),
  ]) {
    const first = await read(query);
    const last = await read({ ...query, offset: 1 });
    assert.equal(first.hasMore, true);
    assert.equal(last.hasMore, false);
    assert.deepEqual([...first.items, ...last.items].map((r) => r.sku).sort(), [
      a.sku,
      b.sku,
    ]);
    assert.deepEqual(
      (await read({ ...query, locationId: foreignLocation })).items,
      [],
    );
    assert.deepEqual((await read({ ...query, q: "%" })).items, []);
  }
  const last = await inventory.reconcile(staff(), { ...query, offset: 1 });
  const rollback = new Error("Rollback missing projection");
  await assert.rejects(
    db.$transaction(async (tx) => {
      await tx.inventoryBalance.delete({
        where: {
          variantId_locationId: {
            locationId,
            variantId: last.items[0].variantId,
          },
        },
      });
      const {
        items: [row],
      } = await reconciliation(tx, branchId, { ...query, offset: 1 });
      assert.equal(row.matches, false);
      assert.equal(row.missingBalance, true);
      assert.equal(row.ledgerOnHand, 4);
      throw rollback;
    }),
    (e) => e === rollback,
  );
  const variants = await inventory.variants(staff(), {
    q: prefix,
    offset: 2,
    limit: 1,
  });
  assert.equal(variants.items[0].id, c.id);
  assert.equal(variants.hasMore, false);
  await assert.rejects(
    inventory.list(staff(), { q: "x".repeat(121) }),
    /invalid/i,
  );
});

test("older suppliers, PO lines and receipts stay identifiable off the choice page without costs", async () => {
  const name = `Paged ${randomUUID()}`;
  for (const suffix of ["A", "B"])
    await procurement.supplier(
      staff(),
      { name: `${name} ${suffix}` },
      randomUUID(),
    );
  const older = await inventory.receiptSuppliers(staff(), {
    q: name,
    limit: 1,
    offset: 1,
  });
  assert.equal(older.items[0].name, `${name} B`);
  assert.equal(
    (await procurement.suppliers(staff(), { q: name, limit: 1 })).hasMore,
    true,
  );
  const supplierId = older.items[0].id;
  const { variantId } = await stockFixture();
  const other = await stockFixture();
  const { sku } = await db.productVariant.findUniqueOrThrow({
    where: { id: variantId },
  });
  for (const deliveryReference of ["BOX-1", "BOX-2"]) {
    const po = await procurement.purchaseOrder(
      staff(["cost.read"]),
      {
        locationId,
        supplierId,
        lines: [variantId, other.variantId].map((id) => ({
          variantId: id,
          quantity: 5,
          unitCost: "7.50",
        })),
      },
      randomUUID(),
    );
    await inventory.receive(
      staff(),
      {
        locationId,
        supplierId,
        purchaseOrderId: po.id,
        deliveryReference,
        lines: [variantId, other.variantId].map((id) => ({
          variantId: id,
          accepted: 1,
          damaged: 1,
          short: 2,
        })),
      },
      randomUUID(),
    );
  }
  const filter = { locationId, q: sku, limit: 1 };
  for (const read of [
    (q: unknown) => procurement.orders(staff(), q),
    (q: unknown) => inventory.receipts(staff(), q),
    (q: unknown) => inventory.receiptOrders(staff(["cost.read"]), q),
  ]) {
    const first = await read(filter);
    const last = await read({ ...filter, offset: 1 });
    assert.equal(first.hasMore, true);
    assert.equal(last.hasMore, false);
    assert.notEqual(first.items[0].id, last.items[0].id);
    assert.equal(last.items[0].supplier.name, `${name} B`);
    assert.equal(last.items[0].location.name, "Synthetic A");
    assert.deepEqual(
      last.items[0].lines.map((l) => l.variant.sku),
      [sku],
    );
    assert.ok(!JSON.stringify(last).includes("unitCost"));
    for (const site of [secondaryLocation, foreignLocation])
      assert.deepEqual((await read({ ...filter, locationId: site })).items, []);
  }
  const cost = await procurement.orders(staff(["cost.read"]), filter);
  assert.equal(cost.items[0].lines[0].unitCost, "7.50");
  const receipt = (await inventory.receipts(staff(), filter)).items[0];
  assert.equal(receipt.actor.name, "Inventory tester");
  assert.equal(receipt.lines[0].short, 2);
  const movement = (await inventory.movements(staff(), filter)).items[0];
  assert.equal(movement.actorName, "Inventory tester");
  assert.equal(movement.source, `${name} B · ${receipt.deliveryReference}`);

  const choice = (await inventory.receiptOrders(staff(), filter)).items[0];
  assert.deepEqual(
    choice.lines.map((l) => l.outstanding),
    [3],
  );
  await inventory.receive(
    staff(),
    {
      supplierId,
      locationId,
      purchaseOrderId: choice.id,
      deliveryReference: "CLOSE-ONE",
      lines: [{ variantId, accepted: 3, damaged: 0, short: 0 }],
    },
    randomUUID(),
  );
  const remaining = await inventory.receiptOrders(staff(), filter);
  assert.equal(remaining.hasMore, false);
  assert.notEqual(remaining.items[0].id, choice.id);
  const partial = (
    await inventory.receiptOrders(staff(), { supplier: name })
  ).items.find((o) => o.id === choice.id);
  assert.deepEqual(
    partial?.lines.map((l) => l.variantId),
    [other.variantId],
  );
});

test("thresholds compare available units, not on-hand, and zero is distinct from unset", async () => {
  const { variantId } = await stockFixture(4);
  const base = { variantId, locationId };
  const low = { variantId, lowStock: "true" };
  const reason = "Synthetic cycle review";
  const adjust = (
    site: string,
    quantityDelta: number,
    bucket: "AVAILABLE" | "UNAVAILABLE",
  ) =>
    inventory.adjust(
      staff(),
      { variantId, locationId: site, quantityDelta, bucket, reason },
      randomUUID(),
    );
  await adjust(secondaryLocation, 1, "UNAVAILABLE");
  await adjust(locationId, 2, "UNAVAILABLE");
  assert.deepEqual((await inventory.list(staff(), low)).items, []);
  const input = {
    ...base,
    expectedThreshold: null,
    reorderThreshold: 3,
    reason,
  };
  const key = randomUUID();
  const [first, retry] = await Promise.all([
    inventory.threshold(staff(), input, key),
    inventory.threshold(staff(), input, key),
  ]);
  assert.equal(first.id, retry.id);
  const audit = await db.auditEvent.findMany({
    where: { action: "inventory.threshold", actorId, entityId: first.id },
  });
  assert.equal(audit.length, 1);
  assert.deepEqual(audit[0].details, input);
  assert.deepEqual((await inventory.list(staff(), low)).items, []);
  const orderId = (await order()).id;
  const hold = await db.$transaction((tx) =>
    reserve(tx, {
      ...base,
      orderId,
      quantity: 1,
      expiresAt: new Date(Date.now() + 600000),
    }),
  );
  const [row] = (await inventory.list(staff(), low)).items;
  assert.equal(row.locationId, locationId);
  assert.equal(row.available, 3);
  assert.equal(row.onHand, 6);
  assert.equal(row.lowStock, true);
  assert.equal(row.reorderThreshold, 3);
  await inventory.threshold(
    staff(),
    {
      ...input,
      locationId: secondaryLocation,
      reorderThreshold: 0,
    },
    randomUUID(),
  );
  const page = await inventory.list(staff(), { ...low, limit: 1 });
  assert.equal(page.hasMore, true);
  assert.equal(
    (await inventory.list(staff(), { ...low, limit: 1, offset: 1 })).items
      .length,
    1,
  );
  await db.$transaction((tx) => releaseReservation(tx, hold.id));
  const [zero] = (await inventory.list(staff(), low)).items;
  assert.equal(zero.reorderThreshold, 0);
  assert.equal(zero.locationId, secondaryLocation);
  await inventory.threshold(
    staff(),
    {
      ...input,
      locationId: secondaryLocation,
      expectedThreshold: 0,
      reorderThreshold: null,
    },
    randomUUID(),
  );
  assert.deepEqual((await inventory.list(staff(), low)).items, []);
  assert.equal(await db.inventoryMovement.count({ where: { variantId } }), 3);
  assert.ok(
    (await inventory.reconcile(staff(), { variantId })).items.every(
      (b) => b.matches,
    ),
  );
});

test("threshold rejects invalid, conflicting, stale and out-of-branch changes", async () => {
  const { variantId } = await stockFixture(1);
  const input = {
    variantId,
    locationId,
    reason: "Synthetic review",
    expectedThreshold: null,
    reorderThreshold: 1,
  };
  for (const reorderThreshold of [-1, 1.1, "0", 1_000_001, undefined])
    assert.throws(
      () =>
        inventory.threshold(
          staff(),
          { ...input, reorderThreshold },
          randomUUID(),
        ),
      /invalid/i,
    );
  assert.throws(
    () => inventory.threshold(staff(), { ...input, reason: " " }, randomUUID()),
    /invalid/i,
  );
  await assert.rejects(
    inventory.threshold(
      staff(),
      { ...input, locationId: foreignLocation },
      randomUUID(),
    ),
    /location/i,
  );
  const key = randomUUID();
  const result = await inventory.threshold(staff(), input, key);
  await assert.rejects(
    inventory.threshold(staff(), { ...input, reorderThreshold: 0 }, key),
    /reuse/i,
  );
  await assert.rejects(
    inventory.threshold(
      staff(),
      { ...input, reorderThreshold: 0 },
      randomUUID(),
    ),
    /changed/i,
  );
  assert.equal(
    await db.auditEvent.count({
      where: { action: "inventory.threshold", entityId: result.id },
    }),
    1,
  );
  const otherBranch = await db.location.findUniqueOrThrow({
    where: { id: foreignLocation },
  });
  assert.deepEqual(
    (
      await inventory.list(
        { ...staff(), branchId: otherBranch.branchId },
        { variantId, lowStock: "true" },
      )
    ).items,
    [],
  );
});

test("posted movement and reservation history reject rewrites in the database itself", async () => {
  const { variantId } = await stockFixture(1);
  const orderId = (await order()).id;
  const hold = await db.$transaction((tx) =>
    reserve(tx, {
      variantId,
      locationId,
      orderId,
      quantity: 1,
      expiresAt: new Date(Date.now() + 600_000),
    }),
  );
  const movement = await db.inventoryMovement.findFirstOrThrow({
    where: { variantId },
  });
  const history = await db.stockReservationHistory.findFirstOrThrow({
    where: { reservationId: hold.id },
  });
  const unexpectedlyWritable = new Error("Expected append-only protection");
  await assert.rejects(
    db.$transaction(async (tx) => {
      await tx.inventoryMovement.update({
        where: { id: movement.id },
        data: { reason: "Attempt to revise" },
      });
      throw unexpectedlyWritable;
    }),
    (e) => e instanceof Error && e !== unexpectedlyWritable,
  );
  await assert.rejects(
    db.$transaction(async (tx) => {
      await tx.stockReservationHistory.delete({ where: { id: history.id } });
      throw unexpectedlyWritable;
    }),
    (e) => e instanceof Error && e !== unexpectedlyWritable,
  );
  await db.$transaction((tx) => releaseReservation(tx, hold.id));
});

test("HTTP staff guard enforces specific permission, branch and revocation for each mutation", async () => {
  const { variantId } = await stockFixture(1);
  const role = await db.role.create({
    data: {
      code: `inv-role-${randomUUID()}`,
      users: { create: { userId: actorId } },
    },
  });
  const grant = async (code: string) => {
    const permission = await db.permission.upsert({
      where: { code },
      create: { code },
      update: {},
    });
    await db.rolePermission.create({
      data: { roleId: role.id, permissionId: permission.id },
    });
  };
  await grant("inventory.read");
  const token = randomBytes(32).toString("base64url");
  const session = await db.staffSession.create({
    data: {
      userId: actorId,
      tokenHash: tokenHash(token),
      expiresAt: new Date(Date.now() + 600_000),
    },
  });
  const app = await NestFactory.create(InventoryTestApp, {
    logger: false,
    abortOnError: false,
  });
  try {
    app.setGlobalPrefix("api/v1");
    await app.listen(0, "127.0.0.1");
    const base = `${await app.getUrl()}/api/v1/admin/inventory`;
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };
    const post = (site: string, key?: string, quantityDelta = 1) =>
      fetch(`${base}/adjustments`, {
        method: "POST",
        headers: {
          ...headers,
          ...(key !== undefined ? { "Idempotency-Key": key } : {}),
        },
        body: JSON.stringify({
          locationId: site,
          variantId,
          quantityDelta,
          reason: "Authorized adjustment",
        }),
      });
    assert.equal((await fetch(base)).status, 401);
    const correct = (site: string, bucket: string, quantityDelta: number) =>
      fetch(`${base}/adjustments`, {
        method: "POST",
        headers: { ...headers, "Idempotency-Key": randomUUID() },
        body: JSON.stringify({
          locationId: site,
          variantId,
          bucket,
          quantityDelta,
          reason: "Damaged unit returned to supplier",
        }),
      });
    assert.equal(
      (await fetch(`${base}?variantId=${variantId}`, { headers })).status,
      200,
    );
    const key = randomUUID();
    assert.equal((await post(locationId, key)).status, 403);
    assert.equal((await correct(locationId, "UNAVAILABLE", -1)).status, 403);
    const setThreshold = (site: string) =>
      fetch(`${base}/thresholds`, {
        method: "POST",
        headers: { ...headers, "Idempotency-Key": randomUUID() },
        body: JSON.stringify({
          variantId,
          locationId: site,
          expectedThreshold: null,
          reorderThreshold: 0,
          reason: "Synthetic opening review",
        }),
      });
    assert.equal((await setThreshold(locationId)).status, 403);
    const costUrl = `${base.replace("/inventory", "/procurement")}/purchase-orders/${randomUUID()}/costs`;
    assert.equal((await fetch(costUrl, { headers })).status, 403);
    const suppliersUrl = `${base}/receipt-suppliers`;
    const receiptOrdersUrl = `${base}/receipt-orders`;
    assert.equal((await fetch(receiptOrdersUrl, { headers })).status, 403);
    assert.equal((await fetch(suppliersUrl, { headers })).status, 403);
    assert.equal((await fetch(`${base}/variants`, { headers })).status, 403);
    await grant("catalogue.read");
    assert.equal(
      (await fetch(`${base}/variants?limit=1`, { headers })).status,
      200,
    );
    await grant("inventory.receive");
    const ownSupplier = await procurement.supplier(
      staff(),
      { name: `Receiving test ${randomUUID()}` },
      randomUUID(),
    );
    const outside = await db.location.findUniqueOrThrow({
      where: { id: foreignLocation },
    });
    const foreign = await db.supplier.create({
      data: {
        name: "Other branch supplier",
        branch: { connect: { id: outside.branchId } },
        actor: {
          create: {
            branchId: outside.branchId,
            name: "Other branch staff",
            email: `${randomUUID()}@example.invalid`,
            passwordHash: "no-login",
          },
        },
      },
    });
    const local = await procurement.purchaseOrder(
      staff(["cost.read"]),
      {
        supplierId: ownSupplier.id,
        locationId,
        lines: [{ variantId, quantity: 5, unitCost: "7.50" }],
      },
      randomUUID(),
    );
    const inactive = await db.location.create({
      data: { branchId, code: randomUUID(), name: "Closed", active: false },
    });
    for (const [site, supplierId] of [
      [foreignLocation, foreign.id],
      [locationId, foreign.id],
      [foreignLocation, ownSupplier.id],
      [inactive.id, ownSupplier.id],
    ]) {
      await db.purchaseOrder.create({
        data: {
          locationId: site,
          supplierId,
          actorId,
          lines: { create: { variantId, quantity: 5 } },
        },
      });
    }
    const visible = await fetch(`${receiptOrdersUrl}?variantId=${variantId}`, {
      headers,
    });
    assert.equal(visible.status, 200);
    const product = await db.productVariant.findUniqueOrThrow({
      where: { id: variantId },
    });
    const supplier = await db.supplier.findUniqueOrThrow({
      where: { id: ownSupplier.id },
    });
    assert.deepEqual(await visible.json(), {
      hasMore: false,
      items: [
        {
          id: local.id,
          supplierId: supplier.id,
          supplier: { name: supplier.name },
          locationId,
          location: { name: "Synthetic A" },
          lines: [{ variantId, variant: { sku: product.sku }, outstanding: 5 }],
        },
      ],
    });
    for (const invalid of ["limit=201", "offset=100001", "branchId=other"])
      assert.equal(
        (await fetch(`${receiptOrdersUrl}?${invalid}`, { headers })).status,
        400,
      );
    assert.equal(
      (
        await fetch(
          `${base.replace("/inventory", "/procurement")}/purchase-orders`,
          { headers },
        )
      ).status,
      403,
    );
    assert.equal((await fetch(costUrl, { headers })).status, 403);
    const choices = await fetch(suppliersUrl, { headers });
    assert.equal(choices.status, 200);
    const list = (
      (await choices.json()) as { items: { id: string; name: string }[] }
    ).items;
    assert.ok(
      list.some((row) => row.id === ownSupplier.id) &&
        !list.some((row) => row.id === foreign.id),
    );
    assert.ok(
      list.every((row) => Object.keys(row).sort().join() === "id,name"),
    );
    assert.equal(
      (
        await fetch(`${base.replace("/inventory", "/procurement")}/suppliers`, {
          headers,
        })
      ).status,
      403,
    );
    await grant("inventory.adjust");
    assert.equal((await setThreshold(foreignLocation)).status, 404);
    assert.equal((await setThreshold(locationId)).status, 201);
    assert.equal((await correct(locationId, "SOLD", -1)).status, 400);
    assert.equal((await correct(locationId, "UNAVAILABLE", -1)).status, 409);
    assert.equal(
      (await correct(foreignLocation, "UNAVAILABLE", -1)).status,
      404,
    );
    assert.equal((await post(foreignLocation, key)).status, 404);
    for (const invalid of [undefined, "", "not-a-uuid"]) {
      assert.equal((await post(locationId, invalid)).status, 400);
    }
    const onHand = async () =>
      (
        await db.inventoryBalance.findUniqueOrThrow({
          where: { variantId_locationId: { variantId, locationId } },
          select: { onHand: true },
        })
      ).onHand;
    assert.equal(await onHand(), 1);
    const accepted = await post(locationId, key);
    const retry = await post(locationId, key);
    assert.equal(accepted.status, 201);
    assert.equal(retry.status, 201);
    assert.deepEqual(await retry.json(), await accepted.json());
    assert.equal((await post(locationId, key, 2)).status, 409);
    assert.equal(await onHand(), 2);
    await db.staffSession.update({
      where: { id: session.id },
      data: { revokedAt: new Date() },
    });
    assert.equal((await post(locationId, key)).status, 401);
    assert.equal(
      await db.inventoryMovement.count({
        where: { variantId, type: "ADJUSTMENT" },
      }),
      1,
    );
  } finally {
    await app.close();
  }
});

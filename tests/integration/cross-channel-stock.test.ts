import { strict as assert } from "node:assert";
import { randomInt, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { ConflictException } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { roles } from "../../apps/api/src/auth/roles";
import { CommerceService } from "../../apps/api/src/commerce/commerce.service";
import { available, postMovement } from "../../apps/api/src/inventory/ledger";
import { reconciliation } from "../../apps/api/src/inventory/reconciliation";
import { assertTestEnvironment } from "../../scripts/test-environment";

const db = new PrismaClient();
const commerce = new CommerceService(db);
const price = "90.25";
const previous = {
  NODE_ENV: process.env.NODE_ENV,
  PILOT_LOCATION_CODE: process.env.PILOT_LOCATION_CODE,
};

before(() => {
  assertTestEnvironment(process.env);
  process.env.NODE_ENV = "test";
});
after(async () => {
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await db.$disconnect();
});

async function lastUnit() {
  const id = randomUUID();
  const code = `last-${id}`;
  const name = "Synthetic final unit";
  const branch = await db.branch.create({
    data: {
      code,
      name,
      organisation: { create: { code, name } },
      locations: { create: { code, name } },
      users: {
        create: {
          name: "Synthetic cashier",
          email: `${code}@example.invalid`,
          passwordHash: "no-login",
        },
      },
    },
    select: {
      id: true,
      locations: { select: { id: true } },
      users: { select: { id: true } },
    },
  });
  process.env.PILOT_LOCATION_CODE = code;
  const cashier = {
    id: branch.users[0]!.id,
    branchId: branch.id,
    permissions: roles.cashier,
  };
  const variant = await db.productVariant.create({
    data: {
      sku: `LAST-${id}`,
      price,
      product: {
        create: {
          name,
          slug: code,
          published: true,
          description: "Disposable cross-channel fixture",
          category: { create: { name, slug: code } },
        },
      },
    },
  });
  const stock = { variantId: variant.id, locationId: branch.locations[0]!.id };
  await db.$transaction((tx) =>
    postMovement(tx, {
      ...stock,
      type: "OPENING",
      referenceId: id,
      reason: "Synthetic last piece",
      quantityDelta: 1,
    }),
  );
  return { cashier, stock, productId: variant.productId, opening: id };
}

for (const first of ["race", "ONLINE", "POS"] as const) {
  const scenario = first === "race" ? "concurrent" : `${first} first`;
  test(`reviewed checkout and quoted counter sale cannot consume the same final unit (${scenario})`, async (t) => {
    const { cashier, stock, productId, opening } = await lastUnit();
    t.after(async () => {
      await db.product.update({
        where: { id: productId },
        data: { published: false },
      });
    });
    const { branchId } = cashier;
    const { variantId, locationId } = stock;
    const line = { variantId, quantity: 1 };
    const cart = await commerce.createCart({});
    await commerce.setItem(cart.id, cart.cartToken, line);
    const basket = {
      locationId,
      items: [line],
      tender: { method: "CASH", amount: price },
    };
    const [bag, quote] = await Promise.all([
      commerce.cart(cart.id, cart.cartToken),
      commerce.posQuote(cashier, basket),
    ]);
    assert.deepEqual(bag.stock, [{ variantId, available: 1 }]);
    assert.equal(bag.review.PICKUP.total, price);
    assert.equal(quote.locationId, locationId);
    assert.equal(quote.items[0]?.available, 1);
    assert.equal(quote.canSubmit, true);
    assert.equal(quote.balance, "0.00");
    assert.match(quote.pricingKey, /^[0-9a-f]{64}$/);

    const phone = `+999${randomInt(100000000, 999999999)}`;
    const webKey = randomUUID(),
      posKey = randomUUID();
    const checkout = () =>
      commerce.checkout(cart.cartToken, webKey, {
        cartId: cart.id,
        reviewKey: bag.review.PICKUP.key,
        customer: { name: "Synthetic shopper", phone },
        fulfilment: { method: "PICKUP" },
        paymentMethod: "TEST",
      });
    const sale = () =>
      commerce.pos(cashier, posKey, {
        ...basket,
        expectedPricing: quote.pricingKey,
      });

    // The ordered cases replay the winner against the other channel's stale review or quote.
    const prior =
      first === "ONLINE"
        ? await checkout()
        : first === "POS"
          ? await sale()
          : null;
    const [web, pos] = await Promise.allSettled([checkout(), sale()]);
    const held = web.status === "fulfilled";
    const winner = held ? web : pos;
    const loser = held ? pos : web;
    assert.ok(winner.status === "fulfilled", "Both channels failed");
    assert.ok(loser.status === "rejected", "Both channels claimed the unit");
    assert.ok(loser.reason instanceof ConflictException);
    assert.equal(loser.reason.getStatus(), 409);
    assert.match(
      loser.reason.message,
      held
        ? /^(Not enough available stock at this location\.|Insufficient stock or stock limit exceeded)$/
        : /^Insufficient stock at location$/,
    );
    const channel = held ? "ONLINE" : "POS";
    if (prior) {
      assert.equal(channel, first);
      assert.equal(winner.value.orderNumber, prior.orderNumber);
    }

    const orders = await db.order.findMany({
      where: { branchId },
      select: {
        id: true,
        orderNumber: true,
        channel: true,
        locationId: true,
        cartId: true,
        customerId: true,
        status: true,
        paymentStatus: true,
        paid: true,
        items: { select: { variantId: true, quantity: true } },
        reservations: true,
        payments: true,
        receipt: true,
      },
    });
    assert.equal(orders.length, 1);
    const order = orders[0]!;
    assert.equal(order.orderNumber, winner.value.orderNumber);
    assert.equal(winner.value.total, price);
    assert.equal(order.channel, channel);
    assert.equal(order.locationId, locationId);
    assert.deepEqual(order.items, [line]);
    assert.equal(order.cartId, held ? cart.id : null);
    assert.equal(order.status, held ? "PENDING_PAYMENT" : "COMPLETED");
    assert.equal(order.paymentStatus, held ? "UNPAID" : "SUCCEEDED");
    assert.equal(order.paid.toFixed(2), held ? "0.00" : price);
    assert.equal(order.reservations.length, held ? 1 : 0);
    assert.equal(order.payments.length, held ? 0 : 1);
    if (held) {
      assert.equal(order.receipt, null);
      const hold = order.reservations[0]!;
      assert.deepEqual(
        [hold.variantId, hold.locationId, hold.status, hold.quantity],
        [variantId, locationId, "ACTIVE", 1],
      );
    } else {
      const payment = order.payments[0]!;
      assert.deepEqual(
        [payment.method, payment.status, payment.captured.toFixed(2)],
        ["CASH", "SUCCEEDED", price],
      );
      assert.equal(order.receipt?.amountPaid.toFixed(2), price);
      assert.equal(order.receipt?.balance.toFixed(2), "0.00");
    }

    const report = await reconciliation(db, branchId, {
      ...stock,
      limit: 1,
      offset: 0,
    });
    const [balance] = report.items;
    assert.ok(balance?.matches);
    assert.equal(available(balance), 0);
    assert.equal(balance.onHand, held ? 1 : 0);
    assert.equal(balance.reserved, held ? 1 : 0);
    const movements = await db.inventoryMovement.findMany({
      where: { variantId },
      orderBy: { quantityDelta: "desc" },
      select: {
        type: true,
        quantityDelta: true,
        referenceId: true,
        locationId: true,
      },
    });
    assert.deepEqual(movements, [
      { type: "OPENING", quantityDelta: 1, referenceId: opening, locationId },
      ...(held
        ? []
        : [
            {
              type: "SALE",
              quantityDelta: -1,
              referenceId: order.id,
              locationId,
            },
          ]),
    ]);
    assert.deepEqual(
      await db.idempotencyKey.findMany({
        where: { key: { in: [webKey, posKey] } },
        select: { key: true },
      }),
      [{ key: held ? webKey : posKey }],
    );
    assert.deepEqual(
      await db.customer.findMany({ where: { phone }, select: { id: true } }),
      held ? [{ id: order.customerId }] : [],
    );
    assert.equal(await db.notification.count({ where: { branchId } }), 0);
    assert.deepEqual(
      await db.auditEvent.findMany({
        where: { actorId: cashier.id },
        select: { action: true, entityId: true },
      }),
      held
        ? []
        : [{ action: "POS_TENDER_RECORDED", entityId: order.payments[0]!.id }],
    );
    assert.deepEqual(
      await db.outboxEvent.findMany({
        where: {
          OR: [
            { payload: { path: ["branchId"], equals: branchId } },
            { payload: { path: ["locationId"], equals: locationId } },
            { payload: { path: ["orderId"], equals: order.id } },
          ],
        },
        select: { type: true, aggregateId: true },
        orderBy: { type: "asc" },
      }),
      [
        { type: "OrderCreated", aggregateId: order.id },
        held
          ? { type: "StockReserved", aggregateId: order.reservations[0]!.id }
          : { type: "PaymentConfirmed", aggregateId: order.payments[0]!.id },
      ],
    );
  });
}

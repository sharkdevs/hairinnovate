import { strict as assert } from "node:assert";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { HttpException } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { roles } from "../../apps/api/src/auth/roles";
import { postMovement } from "../../apps/api/src/inventory/ledger";
import { CommerceService } from "../../apps/api/src/commerce/commerce.service";
import { expireCommerceOrders } from "../../apps/api/src/commerce/payments";
import { readWorkerQueue } from "../../apps/worker/src/queue";
import { reference } from "../../apps/api/src/commerce/shared";
import {
  capabilityHash,
  cents,
  signTestCallback,
  type TestCallback,
} from "../../apps/api/src/commerce/rules";
import {
  tenderAlreadyRecorded,
  tenderFailure,
  tenderNotRecorded,
} from "../../apps/erp/lib/tender-outcome";

const db = new PrismaClient();
const service = new CommerceService(db);
const secret = randomBytes(32).toString("hex");
let branchId: string,
  locationId: string,
  cashierId: string,
  secondStaffId: string,
  productId: string,
  outsideLocation: string;
const staff = (id = cashierId) => ({
  id,
  branchId,
  permissions: [
    "sales.create",
    "catalogue.read",
    "inventory.read",
    "customers.manage",
    "orders.read",
    "orders.manage",
    "payments.refund",
    "discount.apply",
    "reports.read",
    "cost.read",
  ],
});
const customer = { name: "Synthetic guest", phone: "+254700000000" };
const priorEnv = Object.fromEntries(
  [
    "NODE_ENV",
    "COMMERCE_TEST_CALLBACK_SECRET",
    "PILOT_LOCATION_CODE",
    "COMMERCE_TEST_DELIVERY_FEE_KES",
  ].map((key) => [key, process.env[key]]),
);

before(async () => {
  assertTestEnvironment(process.env);
  process.env.NODE_ENV = "test";
  process.env.COMMERCE_TEST_CALLBACK_SECRET = secret;
  process.env.COMMERCE_TEST_DELIVERY_FEE_KES = "15.20";
  const suffix = randomUUID();
  const org = await db.organisation.create({
    data: {
      name: "Synthetic commerce test organisation",
      code: `CO-${suffix}`,
    },
  });
  const branch = await db.branch.create({
    data: {
      organisationId: org.id,
      name: "Synthetic pilot",
      code: `CO-${suffix}`,
    },
  });
  branchId = branch.id;
  const outside = await db.branch.create({
    data: {
      organisationId: org.id,
      name: "Other branch",
      code: `CB-${suffix}`,
    },
  });
  outsideLocation = (
    await db.location.create({
      data: { branchId: outside.id, name: "Other stock", code: `CB-${suffix}` },
    })
  ).id;
  const loc = await db.location.create({
    data: { branchId, name: "Synthetic stock", code: `CO-${suffix}` },
  });
  locationId = loc.id;
  process.env.PILOT_LOCATION_CODE = loc.code;
  cashierId = (
    await db.user.create({
      data: {
        branchId,
        name: "Test cashier",
        email: `cash-${suffix}@example.invalid`,
        passwordHash: "no-login",
      },
    })
  ).id;
  secondStaffId = (
    await db.user.create({
      data: {
        branchId,
        name: "Test approver",
        email: `approve-${suffix}@example.invalid`,
        passwordHash: "no-login",
      },
    })
  ).id;
  const category = await db.category.create({
    data: { name: "Synthetic commerce", slug: `sales-${suffix}` },
  });
  productId = (
    await db.product.create({
      data: {
        categoryId: category.id,
        name: "Synthetic commerce item",
        slug: `sales-${suffix}`,
        description: "Disposable test product",
        published: true,
      },
    })
  ).id;
});
after(async () => {
  await db.$disconnect();
  for (const [k, v] of Object.entries(priorEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

async function stockedVariant(units: number, forProduct = productId) {
  const variant = await db.productVariant.create({
    data: {
      productId: forProduct,
      sku: `SALE-${randomUUID()}`,
      price: "90.25",
    },
  });
  if (units)
    await db.$transaction((tx) =>
      postMovement(tx, {
        variantId: variant.id,
        locationId,
        quantityDelta: units,
        type: "OPENING",
        reason: "Synthetic opening balance",
        referenceId: randomUUID(),
      }),
    );
  return variant;
}
async function guest(variantId: string, quantity = 1, phone = customer.phone) {
  const cart = await service.createCart({});
  await service.setItem(cart.id, cart.cartToken, { variantId, quantity });
  const input = {
    cartId: cart.id,
    reviewKey: (await service.cart(cart.id, cart.cartToken)).review.PICKUP.key,
    customer: { ...customer, phone },
    fulfilment: { method: "PICKUP" },
    paymentMethod: "TEST",
  };
  return {
    cart,
    input,
    checkout: (key = randomUUID()) =>
      service.checkout(cart.cartToken, key, input),
  };
}
async function callbackFor(
  order: { orderNumber: string; lookupToken: string },
  status: TestCallback["status"],
) {
  const intent = await service.initiate(order.lookupToken, randomUUID(), {
    orderNumber: order.orderNumber,
  });
  const attempt = await db.paymentAttempt.findUniqueOrThrow({
    where: { id: intent.attemptId },
  });
  const event: TestCallback = {
    eventId: randomUUID(),
    orderNumber: order.orderNumber,
    paymentId: intent.paymentId,
    attemptId: attempt.id,
    providerReference: attempt.providerReference,
    amount: intent.amount,
    currency: intent.currency,
    status,
  };
  return {
    intent,
    event,
    send: (e: TestCallback = event) =>
      service.callback("test", signTestCallback(e, secret), e),
  };
}

test("bag and sales retain the chosen public description; catalogue edits do not rewrite purchased lines", async () => {
  const { categoryId } = await db.product.findUniqueOrThrow({
    where: { id: productId },
  });
  const original = {
    name: "Synthetic curl study",
    attributes: { Texture: "Curly", Length: "18 inch" },
    thumbnail: {
      url: "/illustrations/curly.svg",
      alt: "Curly sample illustration",
    },
  };
  const product = await db.product.create({
    data: {
      categoryId,
      name: original.name,
      description: "Synthetic option",
      slug: `curl-${randomUUID()}`,
      published: true,
      media: { create: original.thumbnail },
    },
  });
  const variant = await stockedVariant(2, product.id);
  await db.productVariant.update({
    where: { id: variant.id },
    data: { attributes: original.attributes },
  });
  const { cart, checkout } = await guest(variant.id);
  assert.deepEqual(
    (await service.cart(cart.id, cart.cartToken)).items[0]?.selection,
    original,
  );
  const order = await checkout();
  const pos = await service.pos(staff(), randomUUID(), {
    items: [{ variantId: variant.id, quantity: 1 }],
    tender: { method: "CASH", amount: "90.25" },
  });
  await db.product.update({
    where: { id: product.id },
    data: {
      name: "Changed after purchase",
      published: false,
      media: { deleteMany: {} },
      variants: {
        update: {
          where: { id: variant.id },
          data: {
            sku: `EDIT-${randomUUID()}`,
            price: "80",
            attributes: { Texture: "Yaki" },
          },
        },
      },
    },
  });
  const line = (await service.lookup(order.orderNumber, order.lookupToken))
    .items[0];
  assert.deepEqual(line, {
    variantId: variant.id,
    sku: variant.sku,
    quantity: 1,
    unitPrice: "90.25",
    lineTotal: "90.25",
    selection: original,
  });
  assert.deepEqual(
    (await service.detail(staff(), pos.id)).items[0]?.selection,
    original,
  );
  await assert.rejects(
    db.$executeRaw`UPDATE "OrderItem" SET "selection" = NULL WHERE "variantId" = ${variant.id}::uuid`,
    /append-only/,
  );
  // A pre-snapshot order was issued without a selection, not edited later.
  const token = randomBytes(32).toString("base64url");
  const { selection: _selection, ...recorded } = line;
  const historical = await db.order.create({
    data: {
      orderNumber: reference("HI"),
      lookupTokenHash: capabilityHash(token),
      branchId,
      locationId,
      channel: "ONLINE",
      status: "CANCELLED",
      currency: "KES",
      subtotal: recorded.lineTotal,
      total: recorded.lineTotal,
      items: { create: recorded },
    },
  });
  const legacy = (await service.lookup(historical.orderNumber, token)).items[0];
  assert.deepEqual(legacy, { ...line, selection: null });
});

test("checkout reprices, authenticates replay, protects lookup, and rejects changed retries", async () => {
  const variant = await stockedVariant(2);
  const { cart, input, checkout } = await guest(variant.id);
  await db.productVariant.update({
    where: { id: variant.id },
    data: { price: "140.50" },
  });
  const key = randomUUID();
  await assert.rejects(checkout(key), /review/i);
  assert.equal(await db.order.count({ where: { cartId: cart.id } }), 0);
  input.reviewKey = (
    await service.cart(cart.id, cart.cartToken)
  ).review.PICKUP.key;
  const [a, b] = await Promise.all([checkout(key), checkout(key)]);
  assert.deepEqual(a, b);
  await db.productVariant.update({
    where: { id: variant.id },
    data: { price: "140.51" },
  });
  assert.deepEqual(await checkout(key), a);
  assert.equal(a.total, "140.50");
  assert.equal(a.status, "PENDING_PAYMENT");
  await assert.rejects(service.checkout("invalid", key, input));
  await assert.rejects(
    service.checkout(cart.cartToken, key, {
      ...input,
      customer: { ...customer, name: "Changed" },
    }),
  );
  await assert.rejects(
    service.lookup(a.orderNumber, randomBytes(32).toString("base64url")),
  );
  const view = await service.lookup(a.orderNumber, a.lookupToken);
  for (const denied of [
    "id",
    "contactPhone",
    "actorId",
    "lookupTokenHash",
    "lookupToken",
    "customer",
    "address",
    "payments",
  ]) {
    assert.ok(!(denied in view));
  }
  const stored = await db.idempotencyKey.findFirstOrThrow({ where: { key } });
  assert.ok(
    !JSON.stringify(stored).includes(a.lookupToken) &&
      !JSON.stringify(stored).includes(customer.phone),
  );
  assert.equal(
    await db.stockReservation.count({
      where: { order: { orderNumber: a.orderNumber }, status: "ACTIVE" },
    }),
    1,
  );
});

test("substitution at the same total requires review and does not reserve either SKU", async () => {
  const first = await stockedVariant(2);
  const replacement = await stockedVariant(2);
  const { cart, input, checkout } = await guest(first.id);
  await service.setItem(cart.id, cart.cartToken, {
    variantId: first.id,
    quantity: 0,
  });
  await service.setItem(cart.id, cart.cartToken, {
    variantId: replacement.id,
    quantity: 1,
  });
  await assert.rejects(checkout(), /review/i);
  assert.equal(await db.order.count({ where: { cartId: cart.id } }), 0);
  assert.equal(
    await db.stockReservation.count({
      where: { variantId: { in: [first.id, replacement.id] } },
    }),
    0,
  );
  const current = await service.cart(cart.id, cart.cartToken);
  assert.equal(current.review.PICKUP.total, "90.25");
  input.reviewKey = current.review.PICKUP.key;
  const result = await checkout();
  assert.equal(
    (await service.lookup(result.orderNumber, result.lookupToken)).items[0]
      ?.sku,
    replacement.sku,
  );
});

test("concurrent buyers cannot reserve the same final unit; failed checkout rolls back", async () => {
  const variant = await stockedVariant(1);
  const [a, b] = await Promise.all([
    guest(variant.id),
    guest(variant.id, 1, "+254700000001"),
  ]);
  const raced = await Promise.allSettled([a.checkout(), b.checkout()]);
  assert.equal(raced.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(
    await db.orderItem.count({ where: { variantId: variant.id } }),
    1,
  );
  const balance = await db.inventoryBalance.findUniqueOrThrow({
    where: { variantId_locationId: { variantId: variant.id, locationId } },
  });
  assert.equal(balance.onHand, 1);
  assert.equal(balance.reserved, 1);
});

test("failed attempt can retry; signed callback matches every reference and commits stock once", async () => {
  const variant = await stockedVariant(1);
  const order = await (await guest(variant.id)).checkout();
  const fail = await callbackFor(order, "FAILED");
  await fail.send();
  assert.equal(
    (await service.lookup(order.orderNumber, order.lookupToken)).paymentStatus,
    "FAILED",
  );
  const success = await callbackFor(order, "SUCCEEDED");
  assert.notEqual(success.intent.attemptId, fail.intent.attemptId);
  await assert.rejects(service.callback("test", "bad", success.event));
  for (const patch of [
    { amount: "85.00" },
    { currency: "USD" },
    { orderNumber: `HI-${randomUUID()}` },
    { paymentId: randomUUID() },
    { attemptId: randomUUID() },
    { providerReference: `test-${randomUUID()}` },
  ]) {
    await assert.rejects(async () =>
      success.send({ ...success.event, ...patch }),
    );
  }
  await Promise.all([success.send(), success.send()]);
  await assert.rejects(success.send({ ...success.event, status: "FAILED" }));
  assert.equal(
    (await service.lookup(order.orderNumber, order.lookupToken)).status,
    "CONFIRMED",
  );
  assert.equal(
    await db.inventoryMovement.count({
      where: { variantId: variant.id, type: "SALE" },
    }),
    1,
  );
  const internal = await db.order.findUniqueOrThrow({
    where: { orderNumber: order.orderNumber },
  });
  await assert.rejects(
    service.advance(
      { ...staff(), branchId: randomUUID() },
      internal.id,
      randomUUID(),
      { status: "PROCESSING" },
    ),
  );
  await assert.rejects(
    service.advance(staff(), internal.id, randomUUID(), {
      status: "COMPLETED",
    }),
  );
  for (const status of ["PROCESSING", "READY_FOR_PICKUP", "COMPLETED"]) {
    await service.advance(staff(), internal.id, randomUUID(), { status });
  }
  assert.equal(
    (await service.lookup(order.orderNumber, order.lookupToken)).status,
    "COMPLETED",
  );
});

test("late success never settles expired stock; expiry and cancellation release holds exactly once", async () => {
  const variant = await stockedVariant(2);
  const a = await (await guest(variant.id)).checkout();
  const b = await (await guest(variant.id)).checkout();
  const late = await callbackFor(a, "SUCCEEDED");
  const baseline = await readWorkerQueue(db);
  const due = new Date(Date.now() - 60000);
  await db.order.update({
    where: { orderNumber: a.orderNumber },
    data: {
      expiresAt: due,
      reservations: { updateMany: { where: {}, data: { expiresAt: due } } },
    },
  });
  const backlog = await readWorkerQueue(db);
  assert.equal(backlog.ordersDue, baseline.ordersDue + 1);
  assert.equal(backlog.reservationsDue, baseline.reservationsDue + 1);
  assert.ok(backlog.expiryOldestOverdueMs >= 60_000);
  await expireCommerceOrders(db);
  const recovered = await readWorkerQueue(db);
  assert.ok(recovered.ordersDue < backlog.ordersDue);
  assert.ok(recovered.reservationsDue < backlog.reservationsDue);
  await assert.rejects(late.send());
  const second = await db.order.findUniqueOrThrow({
    where: { orderNumber: b.orderNumber },
  });
  await service.advance(staff(), second.id, randomUUID(), {
    status: "CANCELLED",
    reason: "Synthetic cancellation",
  });
  const stock = await db.inventoryBalance.findUniqueOrThrow({
    where: { variantId_locationId: { variantId: variant.id, locationId } },
  });
  assert.equal(stock.onHand, 2);
  assert.equal(stock.reserved, 0);
  assert.equal(
    await db.inventoryMovement.count({
      where: { variantId: variant.id, type: "SALE" },
    }),
    0,
  );
});

test("checkout rejects forged pricing and unpublished stock, normalizes contact and uses the configured delivery fee", async () => {
  const v = await stockedVariant(2);
  const { cart, input } = await guest(v.id, 1, "0700-000-000");
  await assert.rejects(async () =>
    service.checkout(cart.cartToken, randomUUID(), { ...input, total: "0.01" }),
  );
  await assert.rejects(async () =>
    service.checkout(cart.cartToken, randomUUID(), {
      ...input,
      fulfilment: { method: "DELIVERY" },
    }),
  );
  await db.productVariant.update({
    where: { id: v.id },
    data: { active: false },
  });
  await assert.rejects(service.checkout(cart.cartToken, randomUUID(), input));
  await db.productVariant.update({
    where: { id: v.id },
    data: { active: true },
  });
  const attribution = {
    source: "synthetic-social",
    medium: "referral",
    campaign: "synthetic-launch",
  };
  const body = {
    ...input,
    reviewKey: (await service.cart(cart.id, cart.cartToken)).review.DELIVERY!
      .key,
    fulfilment: { method: "DELIVERY", address: "Synthetic address" },
    attribution,
  };
  delete process.env.COMMERCE_TEST_DELIVERY_FEE_KES;
  try {
    await assert.rejects(service.checkout(cart.cartToken, randomUUID(), body));
  } finally {
    process.env.COMMERCE_TEST_DELIVERY_FEE_KES = "15.20";
  }
  process.env.COMMERCE_TEST_DELIVERY_FEE_KES = "20.00";
  try {
    await assert.rejects(
      service.checkout(cart.cartToken, randomUUID(), body),
      /review/i,
    );
    assert.equal(await db.order.count({ where: { cartId: cart.id } }), 0);
  } finally {
    process.env.COMMERCE_TEST_DELIVERY_FEE_KES = "15.20";
  }
  const sale = await service.checkout(cart.cartToken, randomUUID(), body);
  assert.equal(sale.total, "105.45");
  const order = await db.order.findUniqueOrThrow({
    where: { orderNumber: sale.orderNumber },
    include: { customer: true },
  });
  assert.equal(order.contactPhone, customer.phone);
  assert.equal(order.customer?.phone, customer.phone);
  assert.deepEqual(
    (await service.detail(staff(), order.id)).attribution,
    attribution,
  );
  await (await callbackFor(sale, "SUCCEEDED")).send();
  for (const status of [
    "PROCESSING",
    "READY_FOR_DISPATCH",
    "SHIPPED",
    "COMPLETED",
  ]) {
    await service.advance(staff(), order.id, randomUUID(), { status });
  }
  assert.equal(
    await db.deliveryEvent.count({
      where: { shipment: { fulfilment: { orderId: order.id } } },
    }),
    2,
  );
});

test("POS scopes location, discount and customer; split collection retains a receipt and does not double-debit stock", async () => {
  const v = await stockedVariant(3);
  const body = {
    items: [{ variantId: v.id, quantity: 2 }],
    tender: { method: "CASH", amount: "25.50" },
    discount: { amount: "5.00", reason: "Synthetic approval" },
  };
  await assert.rejects(
    service.pos({ ...staff(), permissions: roles.cashier }, randomUUID(), body),
    /forbidden/i,
  );
  await assert.rejects(
    service.posQuote(
      { ...staff(), permissions: ["sales.create", "catalogue.read"] },
      { items: body.items, locationId },
    ),
    /forbidden/i,
  );
  await assert.rejects(
    service.pos(staff(), randomUUID(), {
      ...body,
      locationId: outsideLocation,
    }),
  );
  await assert.rejects(
    service.pos(staff(), randomUUID(), { ...body, customerId: randomUUID() }),
  );
  const key = randomUUID();
  const [receipt, again] = await Promise.all([
    service.pos(staff(), key, body),
    service.pos(staff(), key, body),
  ]);
  assert.deepEqual(receipt, again);
  assert.equal(receipt.total, "175.50");
  assert.equal(receipt.balance, "150.00");
  assert.equal(receipt.paymentStatus, "PARTIALLY_PAID");
  const stillDue = await service.detail(staff(), receipt.id);
  assert.ok(stillDue.receipt?.amountPaid.equals("25.50"));
  const recorded = async () => {
    const stock = await db.inventoryBalance.findUniqueOrThrow({
      where: { variantId_locationId: { variantId: v.id, locationId } },
    });
    return {
      payments: await db.payment.count({ where: { orderId: receipt.id } }),
      cash: await db.auditEvent.count({
        where: {
          action: "POS_TENDER_RECORDED",
          details: { path: ["orderId"], equals: receipt.id },
        },
      }),
      movements: await db.inventoryMovement.count({
        where: { variantId: v.id },
      }),
      stock: [stock.onHand, stock.reserved, stock.unavailable],
    };
  };
  const atSale = await recorded();
  assert.deepEqual(atSale, {
    payments: 1,
    cash: 1,
    movements: 2,
    stock: [1, 0, 0],
  });

  // A later balance payment is keyed by its form: resending it unchanged returns the recorded payment,
  // and changed details under that key are refused because the payment was already recorded.
  const later = randomUUID();
  const part = { method: "CASH", amount: "60.00" };
  const [partial, resent] = await Promise.all([
    service.tender(staff(), receipt.id, later, part),
    service.tender(staff(), receipt.id, later, part),
  ]);
  assert.deepEqual(resent, partial);
  assert.equal(partial.paid, "85.50");
  assert.equal(partial.balance, "90.00");
  assert.equal(partial.paymentStatus, "PARTIALLY_PAID");
  // The ERP's guidance depends on these exact API outcomes; a reworded rollback reason stays "unconfirmed".
  const guidance = (attempt: Promise<unknown>) =>
    attempt.then(
      () => assert.fail("Expected the tender to be refused"),
      (e: unknown) => {
        assert.ok(e instanceof HttpException);
        return tenderFailure(e.getStatus(), e.message);
      },
    );
  assert.equal(
    await guidance(
      service.tender(staff(), receipt.id, later, {
        method: "CASH",
        amount: "61.00",
      }),
    ),
    tenderAlreadyRecorded,
  );
  assert.deepEqual(
    await service.tender(staff(), receipt.id, later, part),
    partial,
  );
  assert.deepEqual(await recorded(), {
    ...atSale,
    payments: 2,
    cash: 2,
  });
  const issued = await service.receipt(staff(), receipt.id);
  assert.equal(issued.original.amountPaid, "25.50");
  assert.equal(issued.original.balance, "150.00");
  assert.deepEqual(issued.current, {
    laterPayments: "60.00",
    refunded: "0.00",
    balance: "90.00",
  });

  assert.equal(
    await guidance(
      service.tender(staff(), receipt.id, randomUUID(), {
        method: "CASH",
        amount: "90.01",
      }),
    ),
    undefined,
  );
  const settled = await service.tender(staff(), receipt.id, randomUUID(), {
    method: "CASH",
    amount: "90.00",
  });
  assert.equal(settled.balance, "0.00");
  assert.equal(settled.status, "COMPLETED");
  // After completion the earlier form still replays its own payment and records nothing new.
  assert.deepEqual(
    await service.tender(staff(), receipt.id, later, part),
    partial,
  );
  assert.equal(
    await guidance(
      service.tender(staff(), receipt.id, later, {
        method: "CASH",
        amount: "90.00",
      }),
    ),
    tenderAlreadyRecorded,
  );
  assert.equal(
    await guidance(service.tender(staff(), receipt.id, randomUUID(), part)),
    tenderNotRecorded,
  );
  assert.deepEqual(await recorded(), {
    ...atSale,
    payments: 3,
    cash: 3,
  });
  const closed = await service.receipt(staff(), receipt.id);
  assert.deepEqual(closed.original, issued.original);
  assert.deepEqual(closed.current, {
    laterPayments: "150.00",
    refunded: "0.00",
    balance: "0.00",
  });
  assert.equal(
    await db.inventoryMovement.count({
      where: { variantId: v.id, type: "SALE" },
    }),
    1,
  );
});

test("refund approval independently authorizes, caps money and units, quarantines once and reconciles reports", async () => {
  const v = await stockedVariant(2);
  const sale = await service.pos(staff(), randomUUID(), {
    items: [{ variantId: v.id, quantity: 2 }],
    tender: { method: "CASH", amount: "180.50" },
  });
  const item = await db.orderItem.findFirstOrThrow({
    where: { orderId: sale.id },
  });
  const input = {
    amount: "90.25",
    reason: "Synthetic return",
    returns: [
      {
        orderItemId: item.id,
        quantity: 1,
        condition: "Damaged",
        disposition: "QUARANTINE",
      },
    ],
  };
  await assert.rejects(
    service.requestRefund(staff(), sale.paymentId, randomUUID(), {
      ...input,
      amount: "180.51",
    }),
  );
  const refund = await service.requestRefund(
    staff(),
    sale.paymentId,
    randomUUID(),
    input,
  );
  const approve = {
    decision: "APPROVED",
    reason: "Synthetic independent review",
  };
  await assert.rejects(
    service.decideRefund(staff(), refund.id, randomUUID(), approve),
  );
  await assert.rejects(
    service.decideRefund(
      { ...staff(secondStaffId), permissions: ["orders.manage"] },
      refund.id,
      randomUUID(),
      approve,
    ),
  );
  await assert.rejects(
    service.decideRefund(
      { ...staff(secondStaffId), branchId: randomUUID() },
      refund.id,
      randomUUID(),
      approve,
    ),
  );
  const key = randomUUID();
  const approved = await service.decideRefund(
    staff(secondStaffId),
    refund.id,
    key,
    approve,
  );
  assert.deepEqual(
    approved,
    await service.decideRefund(staff(secondStaffId), refund.id, key, approve),
  );
  await assert.rejects(
    service.decideRefund(
      staff(secondStaffId),
      refund.id,
      randomUUID(),
      approve,
    ),
  );
  await assert.rejects(
    service.requestRefund(staff(), sale.paymentId, randomUUID(), {
      ...input,
      returns: [{ ...input.returns[0], quantity: 2 }],
    }),
  );
  const b = await db.inventoryBalance.findUniqueOrThrow({
    where: { variantId_locationId: { variantId: v.id, locationId } },
  });
  assert.equal(b.onHand, 1);
  assert.equal(b.unavailable, 1);
  const tender = await db.payment.findUniqueOrThrow({
    where: { id: sale.paymentId },
  });
  assert.equal(tender.status, "PARTIALLY_REFUNDED");
  assert.equal(tender.refunded.toFixed(2), "90.25");
  assert.equal(
    await db.notification.count({
      where: {
        sourceEvent: { type: "RefundRecorded", aggregateId: refund.id },
      },
    }),
    0,
    "An anonymous counter refund still settles without creating a notice",
  );
  assert.equal(
    await db.auditEvent.count({
      where: { entityId: refund.id, action: "REFUND_APPROVED" },
    }),
    1,
  );
  const report = await service.report(
    { ...staff(), permissions: ["reports.read"] },
    {},
  );
  const pos = report.rows.find((r) => r.channel === "POS")!;
  assert.equal(pos.reconciliationExceptions, 0);
  assert.ok(!("cost" in pos) && !("margin" in pos));
  await assert.rejects(
    service.report({ ...staff(), permissions: ["reports.read"] }, {}, true),
  );
  const costReport = await service.report(staff(), {}, true);
  assert.equal(costReport.rows.find((r) => r.channel === "POS")?.margin, null);
  const rows = await db.payment.findMany({
    where: { order: { branchId, channel: "POS" } },
  });
  assert.equal(
    Number(pos.paid) * 100,
    rows.reduce((n, r) => n + r.captured.times(100).toNumber(), 0),
  );
  assert.equal(
    Number(pos.refunded) * 100,
    rows.reduce((n, r) => n + r.refunded.times(100).toNumber(), 0),
  );
  assert.match(await service.csv(staff(), {}), /reconciliationExceptions\r\n/);
});

test("approved return dispositions restock sellable units, discard without stock and keep quarantine unsellable, once each", async () => {
  const restock = await stockedVariant(1);
  const quarantine = await stockedVariant(1);
  const discard = await stockedVariant(1);
  const variants = {
    RESTOCK: restock.id,
    QUARANTINE: quarantine.id,
    DISCARD: discard.id,
  };
  const sale = await service.pos(staff(), randomUUID(), {
    items: Object.values(variants).map((variantId) => ({
      variantId,
      quantity: 1,
    })),
    tender: { method: "CASH", amount: "270.75" },
  });
  const items = await db.orderItem.findMany({ where: { orderId: sale.id } });
  const request = (disposition: keyof typeof variants) =>
    service.requestRefund(staff(), sale.paymentId, randomUUID(), {
      amount: "90.25",
      reason: `Synthetic ${disposition.toLowerCase()} return`,
      returns: [
        {
          orderItemId: items.find((i) => i.variantId === variants[disposition])!
            .id,
          quantity: 1,
          condition: disposition === "RESTOCK" ? "Unopened" : "Opened",
          disposition,
        },
      ],
    });
  const refunds = {
    RESTOCK: await request("RESTOCK"),
    QUARANTINE: await request("QUARANTINE"),
    DISCARD: await request("DISCARD"),
  };
  const ids = Object.values(refunds).map((r) => r.id);
  const posRow = async () =>
    (
      await service.report({ ...staff(), permissions: ["reports.read"] }, {})
    ).rows.find((r) => r.channel === "POS")!;
  const before = await posRow();

  const approver = staff(secondStaffId);
  const approve = {
    decision: "APPROVED",
    reason: "Synthetic independent review",
  };
  const key = randomUUID();
  const first = await service.decideRefund(
    approver,
    refunds.RESTOCK.id,
    key,
    approve,
  );
  const retries = await Promise.allSettled([
    service.decideRefund(approver, refunds.RESTOCK.id, key, approve),
    service.decideRefund(approver, refunds.RESTOCK.id, randomUUID(), approve),
    service.decideRefund(staff(), refunds.RESTOCK.id, randomUUID(), approve),
  ]);
  assert.deepEqual(retries[0], { status: "fulfilled", value: first });
  assert.deepEqual(
    retries.slice(1).map((r) => r.status),
    ["rejected", "rejected"],
  );
  await Promise.all([
    service.decideRefund(
      approver,
      refunds.QUARANTINE.id,
      randomUUID(),
      approve,
    ),
    service.decideRefund(approver, refunds.DISCARD.id, randomUUID(), approve),
  ]);
  for (const id of ids) {
    await assert.rejects(
      service.decideRefund(approver, id, randomUUID(), approve),
      /already decided/i,
    );
  }

  const balance = (variantId: string) =>
    db.inventoryBalance.findUniqueOrThrow({
      where: { variantId_locationId: { variantId, locationId } },
    });
  const ledger = async (variantId: string) =>
    (
      await db.inventoryMovement.findMany({
        where: { variantId },
        select: { type: true, quantityDelta: true, unavailableDelta: true },
      })
    )
      .map((m) => `${m.type}:${m.quantityDelta}:${m.unavailableDelta}`)
      .sort();
  const shelf = await balance(restock.id);
  assert.deepEqual(
    [shelf.onHand, shelf.reserved, shelf.unavailable],
    [1, 0, 0],
  );
  assert.deepEqual(await ledger(restock.id), [
    "OPENING:1:0",
    "RETURN:1:0",
    "SALE:-1:0",
  ]);
  const held = await balance(quarantine.id);
  assert.deepEqual([held.onHand, held.reserved, held.unavailable], [1, 0, 1]);
  assert.deepEqual(await ledger(quarantine.id), [
    "OPENING:1:0",
    "RETURN_DAMAGED:1:1",
    "SALE:-1:0",
  ]);
  const gone = await balance(discard.id);
  assert.deepEqual([gone.onHand, gone.reserved, gone.unavailable], [0, 0, 0]);
  assert.deepEqual(await ledger(discard.id), ["OPENING:1:0", "SALE:-1:0"]);

  const quote = await service.posQuote(staff(), {
    items: Object.values(variants).map((variantId) => ({
      variantId,
      quantity: 1,
    })),
    locationId,
  });
  const sellable = new Map(quote.items.map((i) => [i.variantId, i.available]));
  assert.equal(sellable.get(restock.id), 1);
  assert.equal(sellable.get(quarantine.id), 0);
  assert.equal(sellable.get(discard.id), 0);
  await assert.rejects(
    service.pos(staff(), randomUUID(), {
      items: [{ variantId: quarantine.id, quantity: 1 }],
      tender: { method: "CASH", amount: "90.25" },
    }),
    /not enough available stock/i,
  );
  const online = await guest(quarantine.id);
  const bag = await service.cart(online.cart.id, online.cart.cartToken);
  assert.deepEqual(bag.stock, [{ variantId: quarantine.id, available: 0 }]);
  await assert.rejects(online.checkout(), /insufficient stock/i);

  const tender = await db.payment.findUniqueOrThrow({
    where: { id: sale.paymentId },
  });
  assert.equal(tender.status, "REFUNDED");
  assert.equal(tender.refunded.toFixed(2), "270.75");
  const order = await db.order.findUniqueOrThrow({ where: { id: sale.id } });
  assert.equal(order.status, "REFUNDED");
  assert.equal(order.refunded.toFixed(2), "270.75");
  assert.equal(
    await db.refund.count({ where: { paymentId: sale.paymentId } }),
    3,
  );
  assert.equal(
    await db.refund.count({
      where: { id: { in: ids }, status: "APPROVED", decidedBy: secondStaffId },
    }),
    3,
  );
  for (const id of ids) {
    assert.equal(
      await db.auditEvent.count({
        where: { entityId: id, action: "REFUND_APPROVED" },
      }),
      1,
    );
    assert.equal(
      await db.outboxEvent.count({
        where: { aggregateId: id, type: "RefundRecorded" },
      }),
      1,
    );
  }
  assert.equal(
    await db.paymentHistory.count({
      where: { paymentId: sale.paymentId, actorId: secondStaffId },
    }),
    3,
  );

  // Approval date does not move the order-created cohort: only refunds change, each counted once.
  const after = await posRow();
  assert.equal(before.reconciliationExceptions, 0);
  assert.equal(after.reconciliationExceptions, 0);
  assert.equal(after.orderCount, before.orderCount);
  assert.equal(after.paid, before.paid);
  assert.equal(cents(after.refunded) - cents(before.refunded), 27075n);
  assert.equal(cents(before.collected) - cents(after.collected), 27075n);
  const tenders = await db.payment.findMany({
    where: { order: { branchId, channel: "POS" } },
    select: { captured: true, refunded: true },
  });
  assert.equal(
    cents(after.paid),
    tenders.reduce((n, t) => n + cents(t.captured.toFixed(2)), 0n),
  );
  assert.equal(
    cents(after.refunded),
    tenders.reduce((n, t) => n + cents(t.refunded.toFixed(2)), 0n),
  );

  // The restocked unit is genuinely sellable again.
  await (await guest(restock.id)).checkout();
  const resold = await balance(restock.id);
  assert.deepEqual([resold.onHand, resold.reserved], [1, 1]);
});

test("an owner can remove multiple withdrawn SKUs without leaking their archived retail projections", async () => {
  const one = await stockedVariant(1),
    two = await stockedVariant(1);
  const { cart, input } = await guest(one.id);
  await service.setItem(cart.id, cart.cartToken, {
    variantId: two.id,
    quantity: 1,
  });
  await db.productVariant.updateMany({
    where: { id: { in: [one.id, two.id] } },
    data: { active: false },
  });
  const review = await service.cart(cart.id, cart.cartToken);
  assert.equal(review.items.length, 0);
  assert.equal(review.unavailableItems.length, 2);
  await assert.rejects(service.checkout(cart.cartToken, randomUUID(), input));
  await service.setItem(cart.id, cart.cartToken, {
    variantId: one.id,
    quantity: 0,
  });
  const empty = await service.setItem(cart.id, cart.cartToken, {
    variantId: two.id,
    quantity: 0,
  });
  assert.deepEqual(empty.unavailableItems, []);
  assert.equal(empty.subtotal, "0.00");
});

test("approved buyer can order minimum bulk quantity at the server trade price; unverified contacts cannot", async () => {
  const v = await stockedVariant(4),
    suffix = randomUUID();
  const attributes = { Texture: "Wave", Length: "16 inch" };
  await db.productVariant.update({ where: { id: v.id }, data: { attributes } });
  const buyer = await db.customer.create({
    data: {
      name: "Synthetic trade buyer",
      phone: `+2547${Math.floor(Math.random() * 1e8)
        .toString()
        .padStart(8, "0")}`,
      branches: { create: { branchId } },
    },
  });
  const token = randomBytes(32).toString("base64url");
  await db.customerSession.create({
    data: {
      customerId: buyer.id,
      tokenHash: createHash("sha256").update(token).digest("hex"),
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
  const list = await db.priceList.create({
    data: {
      name: `Synthetic trade ${suffix}`,
      items: {
        create: { variantId: v.id, price: "70.50", minimumQuantity: 2 },
      },
    },
  });
  const tier = await db.tradePriceList.create({
    data: { branchId, priceListId: list.id, minimumUnits: 2 },
  });
  const account = await db.tradeAccount.create({
    data: {
      customerId: buyer.id,
      priceListId: tier.id,
      businessName: "Synthetic Trade",
    },
  });
  const { cart } = await guest(v.id);
  const body = {
    cartId: cart.id,
    fulfilment: { method: "PICKUP" },
    paymentMethod: "TEST",
    reviewKey: (await service.cart(cart.id, cart.cartToken)).review.PICKUP.key,
  };
  await assert.rejects(
    service.checkoutTrade(
      cart.cartToken,
      randomBytes(32).toString("base64url"),
      randomUUID(),
      body,
    ),
  );
  await assert.rejects(
    service.checkoutTrade(cart.cartToken, token, randomUUID(), body),
  );
  await db.tradeAccount.update({
    where: { id: account.id },
    data: {
      status: "APPROVED",
      approverId: secondStaffId,
      approvedAt: new Date(),
    },
  });
  await assert.rejects(
    service.checkoutTrade(cart.cartToken, token, randomUUID(), body),
  );
  await service.setItem(cart.id, cart.cartToken, {
    variantId: v.id,
    quantity: 2,
  });
  const quote = await service.tradeCart(cart.id, cart.cartToken, token);
  assert.deepEqual(quote.items[0]?.selection, {
    name: "Synthetic commerce item",
    attributes,
    thumbnail: null,
  });
  assert.equal(quote.items[0]?.unitPrice, "70.50");
  assert.equal(quote.subtotal, "141.00");
  await assert.rejects(
    service.checkoutTrade(cart.cartToken, token, randomUUID(), body),
    /review/i,
  );
  body.reviewKey = quote.review.PICKUP.key;
  await service.setItem(cart.id, cart.cartToken, {
    variantId: v.id,
    quantity: 3,
  });
  await assert.rejects(
    service.checkoutTrade(cart.cartToken, token, randomUUID(), body),
    /review/i,
  );
  await service.setItem(cart.id, cart.cartToken, {
    variantId: v.id,
    quantity: 2,
  });
  await db.priceListItem.updateMany({
    where: { priceListId: list.id, variantId: v.id },
    data: { price: "69.50" },
  });
  await assert.rejects(
    service.checkoutTrade(cart.cartToken, token, randomUUID(), body),
    /review/i,
  );
  assert.equal(
    await db.stockReservation.count({ where: { variantId: v.id } }),
    0,
  );
  body.reviewKey = (
    await service.tradeCart(cart.id, cart.cartToken, token)
  ).review.PICKUP.key;
  const placed = await service.checkoutTrade(
    cart.cartToken,
    token,
    randomUUID(),
    body,
  );
  assert.equal(placed.total, "139.00");
  const order = await db.order.findUniqueOrThrow({
    where: { orderNumber: placed.orderNumber },
  });
  assert.equal(order.customerId, buyer.id);
  assert.equal(order.channel, "TRADE");
  await db.productVariant.update({
    where: { id: v.id },
    data: { attributes: { Texture: "Straight" } },
  });
  assert.deepEqual(
    (await service.lookup(placed.orderNumber, placed.lookupToken)).items[0]
      ?.selection,
    quote.items[0]?.selection,
  );
  await (await callbackFor(placed, "SUCCEEDED")).send();
  const trade = (await service.report(staff(), {})).rows.find(
    (r) => r.channel === "TRADE",
  );
  assert.equal(trade?.paid, "139.00");
  assert.equal(trade?.reconciliationExceptions, 0);
});

test("POS deposit refunds cannot strand an outstanding balance, including a previously requested refund", async () => {
  const variant = await stockedVariant(1);
  const sale = await service.pos(staff(), randomUUID(), {
    items: [{ variantId: variant.id, quantity: 1 }],
    tender: { method: "CASH", amount: "25.00" },
  });
  const input = { amount: "25.00", reason: "Synthetic deposit reversal" };
  await assert.rejects(
    service.requestRefund(staff(), sale.paymentId, randomUUID(), input),
    /settled/i,
  );
  assert.equal(
    await db.refund.count({ where: { paymentId: sale.paymentId } }),
    0,
  );
  const queued = await db.refund.create({
    data: {
      ...input,
      currency: "KES",
      requestedBy: cashierId,
      paymentId: sale.paymentId,
    },
  });
  await assert.rejects(
    service.decideRefund(staff(secondStaffId), queued.id, randomUUID(), {
      decision: "APPROVED",
      reason: "Review previously queued request",
    }),
    /settled/i,
  );
  assert.equal(
    (
      await db.payment.findUniqueOrThrow({ where: { id: sale.paymentId } })
    ).refunded.toFixed(2),
    "0.00",
  );
  await service.decideRefund(staff(secondStaffId), queued.id, randomUUID(), {
    decision: "REJECTED",
    reason: "Balance is outstanding",
  });
  const settled = await service.tender(staff(), sale.id, randomUUID(), {
    method: "CASH",
    amount: "65.25",
  });
  assert.equal(settled.status, "COMPLETED");
  assert.equal(settled.balance, "0.00");
});

test("online partial pre-fulfilment refunds are rejected without blocking fulfilment; a full reversal remains possible", async () => {
  const variant = await stockedVariant(1);
  const checkout = await (await guest(variant.id)).checkout();
  const callback = await callbackFor(checkout, "SUCCEEDED");
  await callback.send();
  const order = await db.order.findUniqueOrThrow({
    where: { orderNumber: checkout.orderNumber },
  });
  const paymentId = callback.intent.paymentId;
  const input = { amount: "30.00", reason: "Synthetic partial reversal" };
  await assert.rejects(
    service.requestRefund(staff(), paymentId, randomUUID(), input),
    /partial/i,
  );
  await service.advance(staff(), order.id, randomUUID(), {
    status: "PROCESSING",
  });
  const queued = await db.refund.create({
    data: { ...input, currency: "KES", requestedBy: cashierId, paymentId },
  });
  await assert.rejects(
    service.decideRefund(staff(secondStaffId), queued.id, randomUUID(), {
      decision: "APPROVED",
      reason: "Review previously queued request",
    }),
    /partial/i,
  );
  await service.decideRefund(staff(secondStaffId), queued.id, randomUUID(), {
    decision: "REJECTED",
    reason: "Still processing",
  });
  await service.advance(staff(), order.id, randomUUID(), {
    status: "READY_FOR_PICKUP",
  });
  const full = await service.requestRefund(staff(), paymentId, randomUUID(), {
    ...input,
    amount: checkout.total,
  });
  await service.decideRefund(staff(secondStaffId), full.id, randomUUID(), {
    decision: "APPROVED",
    reason: "Full synthetic reversal",
  });
  assert.equal(
    (await service.lookup(checkout.orderNumber, checkout.lookupToken)).status,
    "REFUNDED",
  );
});

test("cross-branch guest checkout deduplicates canonical contact without creating a customer access grant", async () => {
  const other = await db.location.findUniqueOrThrow({
    where: { id: outsideLocation },
    select: { branchId: true },
  });
  const digits = Math.floor(Math.random() * 1e8)
    .toString()
    .padStart(8, "0");
  const master = await db.customer.create({
    data: {
      name: "Existing private profile",
      phone: `+2547${digits}`,
      email: `${randomUUID()}@example.invalid`,
      branches: { create: { branchId: other.branchId } },
    },
  });
  const variant = await stockedVariant(2);
  const placed = await (await guest(variant.id, 1, `07${digits}`)).checkout();
  const order = await db.order.findUniqueOrThrow({
    where: { orderNumber: placed.orderNumber },
  });
  assert.equal(order.customerId, master.id);
  assert.equal(order.contactName, customer.name);
  const persisted = await db.customer.findUniqueOrThrow({
    where: { id: master.id },
    include: { branches: true },
  });
  assert.equal(persisted.name, master.name);
  assert.equal(persisted.email, master.email);
  assert.deepEqual(
    persisted.branches.map((b) => b.branchId),
    [other.branchId],
  );
  await assert.rejects(
    service.pos(staff(), randomUUID(), {
      customerId: master.id,
      items: [{ variantId: variant.id, quantity: 1 }],
      tender: { method: "CASH", amount: "90.25" },
    }),
    /not found/i,
  );
  const projection = await service.lookup(
    placed.orderNumber,
    placed.lookupToken,
  );
  assert.ok(!JSON.stringify(projection).includes(master.name));
  assert.ok(!JSON.stringify(projection).includes(master.email!));
});

test("branch overview counts a paid order once across two manual touches and keeps attribution separate from revenue", async () => {
  const variant = await stockedVariant(2);
  const tag = `scope-${randomUUID()}`;
  const basket = await guest(variant.id);
  const start = (
    await db.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`
  )[0]!.now;
  const placed = await service.checkout(basket.cart.cartToken, randomUUID(), {
    ...basket.input,
    attribution: { source: "tiktok", campaign: tag },
  });
  await (await callbackFor(placed, "SUCCEEDED")).send();
  await (await guest(variant.id)).checkout(); // An unpaid basket is not collected revenue.
  const order = await db.order.findUniqueOrThrow({
    where: { orderNumber: placed.orderNumber },
  });
  for (const source of ["instagram", "whatsapp"]) {
    const convo = await db.conversation.upsert({
      where: {
        branchId_customerId_channel: {
          branchId,
          customerId: order.customerId!,
          channel: `${source.toUpperCase()}_MANUAL`,
        },
      },
      create: {
        branchId,
        customerId: order.customerId!,
        channel: `${source.toUpperCase()}_MANUAL`,
      },
      update: {},
    });
    await db.attributionTouchpoint.create({
      data: {
        conversationId: convo.id,
        orderId: order.id,
        customerId: order.customerId!,
        source,
        medium: "staff-assisted",
        campaign: tag,
        actorId: cashierId,
      },
    });
  }
  const end = (
    await db.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`
  )[0]!.now;
  const range = { from: start.toISOString(), to: end.toISOString() };
  const result = await service.overview(staff(), range);
  assert.deepEqual(
    result.rows.map((r) => [r.currency, r.orderCount, r.gross, r.collected]),
    [["KES", 1, "90.25", "90.25"]],
  );
  assert.deepEqual(result.daily, [
    {
      date: new Intl.DateTimeFormat("sv-SE", {
        timeZone: "Africa/Nairobi",
      }).format(order.createdAt),
      currency: "KES",
      gross: "90.25",
      collected: "90.25",
      refunded: "0.00",
      balance: "0.00",
    },
  ]);
  assert.deepEqual(
    result.attribution
      .filter((r) => r.campaign === tag)
      .map((r) => [r.kind, r.source, r.orderCount])
      .sort(),
    [
      ["LANDING", "tiktok", 1],
      ["MANUAL", "instagram", 1],
      ["MANUAL", "whatsapp", 1],
    ],
  );
  assert.ok(result.rows.every((r) => !("margin" in r) && !("cost" in r)));
  const outside = await db.location.findUniqueOrThrow({
    where: { id: outsideLocation },
  });
  const other = await service.overview(
    { ...staff(), branchId: outside.branchId },
    range,
  );
  assert.deepEqual(other.attribution, []);
  assert.deepEqual(other.daily, []);
  assert.deepEqual(other.previous.rows, []);
  await assert.rejects(
    service.overview({ ...staff(), permissions: ["orders.read"] }, range),
  );
});

test("overview splits Nairobi days and the preceding interval without multiplying split tenders or assigning currencies", async () => {
  const sale = {
    branchId,
    locationId,
    channel: "POS" as const,
    status: "CONFIRMED" as const,
    currency: "KES",
    subtotal: "10.25",
    total: "10.25",
  };
  for (const [createdAt, currency] of [
    ["2024-02-25T20:59:59.999Z", "KES"], // Outside both periods.
    ["2024-02-25T21:00:00.000Z", "KES"],
    ["2024-02-27T20:59:59.999Z", "KES"],
    ["2024-02-27T21:00:00.000Z", "USD"],
    ["2024-02-29T20:59:59.999Z", "KES"],
    ["2024-02-29T21:00:00.000Z", "KES"],
  ] as const) {
    await db.order.create({
      data: { ...sale, orderNumber: randomUUID(), currency, createdAt },
    });
  }
  await db.order.create({
    data: {
      ...sale,
      orderNumber: randomUUID(),
      createdAt: "2024-02-28T20:59:59.999Z",
      payments: {
        create: ["6.00", "4.25"].map((amount) => ({
          method: "CASH",
          currency: "KES",
          amount,
          captured: amount,
          status: "SUCCEEDED" as const,
          refunds:
            amount === "6.00"
              ? {
                  create: (["APPROVED", "APPROVED", "REQUESTED"] as const).map(
                    (status) => ({
                      amount: "1.05",
                      currency: "KES",
                      reason: "Synthetic return",
                      requestedBy: cashierId,
                      status,
                    }),
                  ),
                }
              : undefined,
        })),
      },
    },
  });
  const range = {
    from: "2024-02-27T21:00:00.000Z",
    to: "2024-02-29T21:00:00.000Z",
  };
  const result = await service.overview(
    { ...staff(), permissions: ["reports.read"] },
    range,
  );
  const unpaid = {
    currency: "KES",
    gross: "10.25",
    collected: "0.00",
    refunded: "0.00",
    balance: "10.25",
  };
  assert.deepEqual(result.daily, [
    {
      ...unpaid,
      date: "2024-02-28",
      collected: "8.15",
      refunded: "2.10",
      balance: "0.00",
    },
    { ...unpaid, date: "2024-02-28", currency: "USD" },
    { ...unpaid, date: "2024-02-29" },
  ]);
  assert.deepEqual(result.previous, {
    from: "2024-02-25T21:00:00.000Z",
    to: range.from,
    rows: [{ ...unpaid, gross: "20.50", balance: "20.50" }],
  });
  await assert.rejects(service.overview(staff(), { ...range, to: range.from }));
});

test("staff order register combines status with exact references, pages within the branch and details persisted charges", async () => {
  const v = await stockedVariant(5);
  const { cart, input } = await guest(v.id);
  const online = await service.checkout(cart.cartToken, randomUUID(), {
    ...input,
    reviewKey: (await service.cart(cart.id, cart.cartToken)).review.DELIVERY!
      .key,
    fulfilment: { method: "DELIVERY", address: "Synthetic register lane" },
  });
  const pending = await db.order.findUniqueOrThrow({
    where: { orderNumber: online.orderNumber },
  });
  const deadline = pending.expiresAt?.toISOString();
  assert.ok(deadline);
  const cancelled: string[] = [];
  for (let i = 0; i < 2; i += 1) {
    const { orderNumber } = await (await guest(v.id)).checkout();
    const { id } = await db.order.findUniqueOrThrow({ where: { orderNumber } });
    await service.advance(staff(), id, randomUUID(), {
      status: "CANCELLED",
      reason: "Synthetic register cancellation",
    });
    cancelled.push(id);
  }
  const sale = await service.pos(staff(), randomUUID(), {
    items: [{ variantId: v.id, quantity: 2 }],
    tender: { method: "CASH", amount: "175.50" },
    discount: { amount: "5.00", reason: "Synthetic approval" },
  });
  const list = (query: Record<string, string>, actor = staff()) =>
    service.list(actor, query);
  const ids = (page: { items: { id: string }[] }) =>
    page.items.map((o) => o.id);

  const hit = await list({
    reference: pending.orderNumber,
    status: "PENDING_PAYMENT",
  });
  assert.deepEqual(ids(hit), [pending.id]);
  assert.equal(hit.items[0]?.paymentStatus, pending.paymentStatus);
  assert.equal(hit.items[0]?.expiresAt, deadline);
  assert.deepEqual(
    ids(await list({ reference: pending.orderNumber, status: "CANCELLED" })),
    [],
  );
  const receipt = await list({
    reference: sale.receiptNumber,
    status: "COMPLETED",
  });
  assert.deepEqual(ids(receipt), [sale.id]);
  assert.equal(receipt.items[0]?.expiresAt, null);
  assert.deepEqual(
    ids(
      await list({ reference: sale.receiptNumber, status: "PENDING_PAYMENT" }),
    ),
    [],
  );

  const all = ids(await list({ status: "CANCELLED", limit: "100" }));
  const paged: string[] = [];
  for (let offset: number | null = 0; offset !== null;) {
    const page = await list({
      status: "CANCELLED",
      limit: "1",
      offset: String(offset),
    });
    assert.ok(
      page.items.every((o) => o.status === "CANCELLED" && o.balance === "0.00"),
    );
    paged.push(...ids(page));
    offset = page.nextOffset;
  }
  assert.deepEqual(paged, all);
  assert.ok(cancelled.every((id) => all.includes(id)));
  assert.ok(!all.includes(pending.id) && !all.includes(sale.id));

  const outside = await db.location.findUniqueOrThrow({
    where: { id: outsideLocation },
  });
  const elsewhere = { ...staff(), branchId: outside.branchId };
  assert.deepEqual(
    ids(await list({ reference: pending.orderNumber }, elsewhere)),
    [],
  );
  assert.ok(
    !ids(await list({ status: "CANCELLED", limit: "100" }, elsewhere)).some(
      (id) => cancelled.includes(id),
    ),
  );
  await assert.rejects(service.detail(elsewhere, pending.id), /not found/i);
  await assert.rejects(
    list({}, { ...staff(), permissions: ["sales.create"] }),
    /forbidden/i,
  );

  const charges = async (id: string) => {
    const o = await service.detail(staff(), id);
    return [
      o.subtotal,
      o.discount,
      o.deliveryFee,
      o.tax,
      o.total,
      o.paid,
      o.refunded,
      o.balance,
      o.expiresAt,
    ];
  };
  assert.deepEqual(await charges(pending.id), [
    "90.25",
    "0.00",
    "15.20",
    null,
    "105.45",
    "0.00",
    "0.00",
    "105.45",
    deadline,
  ]);
  assert.deepEqual(await charges(sale.id), [
    "180.50",
    "5.00",
    "0.00",
    null,
    "175.50",
    "175.50",
    "0.00",
    "0.00",
    null,
  ]);
  const voidedId = cancelled[0]!;
  await db.order.update({
    where: { id: voidedId },
    data: { taxTotal: "0.00" },
  });
  const voided = await service.detail(staff(), voidedId);
  assert.deepEqual(
    [voided.status, voided.tax, voided.total, voided.paid, voided.balance],
    ["CANCELLED", "0.00", "90.25", "0.00", "0.00"],
  );
});

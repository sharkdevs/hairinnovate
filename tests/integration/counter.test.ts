import { strict as assert } from "node:assert";
import { randomInt, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { INestApplication } from "@nestjs/common";
import { makeApp } from "../../apps/api/src/application";
import { Db } from "../../apps/api/src/db";
import { postMovement } from "../../apps/api/src/inventory/ledger";
import { assertTestEnvironment } from "../../scripts/test-environment";

let app: INestApplication, db: Db, base: string;
let manager: string, cashier: string, inventory: string, otherCashier: string;
let branchId: string, locationId: string, emptyId: string, outsideId: string;
let customerId: string, variantId: string, sku: string;

function request(
  path: string,
  token: string,
  data?: unknown,
  method = data === undefined ? "GET" : "POST",
  key: string = randomUUID(),
) {
  return fetch(`${base}/${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "idempotency-key": key,
    },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
}
async function login(email: string) {
  const res = await request("auth/login", "", {
    email,
    password: process.env.SEED_PASSWORD,
  });
  assert.equal(res.status, 200);
  return (await res.json()).token as string;
}
before(async () => {
  assertTestEnvironment(process.env);
  app = await makeApp();
  await app.listen(0, "127.0.0.1");
  base = `${await app.getUrl()}/api/v1`;
  db = app.get(Db);
  [manager, cashier, inventory] = await Promise.all(
    ["manager", "cashier", "inventory"].map((r) => login(`${r}@example.test`)),
  );
  const key = randomUUID();
  const staff = await db.user.findUniqueOrThrow({
    where: { email: "cashier@example.test" },
    include: { branch: true, roles: true },
  });
  branchId = staff.branch!.id;
  const outside = await db.branch.create({
    data: {
      name: "Synthetic counter branch",
      code: `other-${key}`,
      organisationId: staff.branch!.organisationId,
    },
  });
  const outsider = await db.user.create({
    data: {
      name: "Other branch cashier",
      email: `counter-${key}@example.test`,
      passwordHash: staff.passwordHash,
      branchId: outside.id,
      roles: { create: staff.roles.map(({ roleId }) => ({ roleId })) },
    },
  });
  otherCashier = await login(outsider.email);
  const place = async (code: string) =>
    (
      await db.location.findFirstOrThrow({
        where: { code, branchId, active: true },
      })
    ).id;
  [locationId, emptyId] = await Promise.all([
    place("NBO-SHOP"),
    place("NBO-STORE"),
  ]);
  outsideId = (
    await db.location.create({
      data: {
        name: "Outside",
        code: `outside-${key}`,
        branchId: outside.id,
      },
    })
  ).id;
  sku = `COUNTER-${key}`;
  const product = await db.product.create({
    data: {
      name: "Synthetic counter piece",
      description: "Isolated register test",
      slug: `counter-${key}`,
      published: true,
      category: {
        create: { name: "Synthetic counter", slug: `counter-${key}` },
      },
      variants: { create: { sku, price: "50.25" } },
    },
    include: { variants: true },
  });
  variantId = product.variants[0]!.id;
  await db.$transaction((tx) =>
    postMovement(tx, {
      type: "OPENING",
      variantId,
      locationId,
      quantityDelta: 8,
      reason: "Synthetic counter test opening",
      referenceId: key,
    }),
  );
  const customer = await db.customer.create({
    data: {
      name: "Synthetic counter buyer",
      phone: `+2547${randomInt(10000000, 99999999)}`,
      branches: { create: { branchId } },
    },
  });
  customerId = customer.id;
  const list = await db.priceList.create({
    data: {
      name: `Counter ${key}`,
      items: { create: { variantId, price: "39.75", minimumQuantity: 2 } },
    },
  });
  const tier = await db.tradePriceList.create({
    data: { branchId, priceListId: list.id, minimumUnits: 2 },
  });
  await db.tradeAccount.create({
    data: {
      customerId,
      businessName: "Synthetic counter buyer",
      priceListId: tier.id,
      status: "APPROVED",
    },
  });
});
after(async () => {
  if (app) await app.close();
});

test("counter preview is read-only, scoped to selected stock, and guards both prices and entitlements on sale", async () => {
  const basket = { locationId, items: [{ variantId, quantity: 2 }] };
  const discount = { amount: "3.25", reason: "Synthetic discount" };
  const tender = { amount: "20.25", method: "CASH" };
  const quote = (actor: string, data: unknown) =>
    request("pos/quotes", actor, data);
  const sale = (actor: string, data: unknown) =>
    request("pos/sales", actor, data);
  const priced = await quote(manager, { ...basket, discount, tender });
  assert.equal(priced.status, 200);
  const preview = await priced.json();
  assert.deepEqual(
    [
      preview.items[0].available,
      preview.items[0].unitPrice,
      preview.items[0].lineTotal,
      preview.subtotal,
      preview.discount,
      preview.total,
      preview.balance,
    ],
    [8, "50.25", "100.50", "100.50", "3.25", "97.25", "77.00"],
  );
  assert.equal(preview.canSubmit, true);
  const empty = await (
    await quote(cashier, { ...basket, locationId: emptyId })
  ).json();
  assert.equal(empty.items[0].available, 0);
  assert.equal(empty.canSubmit, false);
  assert.equal((await quote(inventory, basket)).status, 403);
  assert.equal(
    (await quote(cashier, { ...basket, locationId: outsideId })).status,
    404,
  );
  assert.equal((await quote(cashier, { ...basket, discount })).status, 403);
  assert.equal(
    (await sale(cashier, { ...basket, discount, tender })).status,
    403,
  );
  for (const command of [quote, sale]) {
    assert.equal(
      (
        await command(cashier, {
          ...basket,
          customerId,
          channel: "TRADE",
          tender,
        })
      ).status,
      403,
    );
  }
  const trade = { ...basket, customerId, channel: "TRADE" };
  assert.equal(
    (await quote(manager, { ...trade, items: [{ variantId, quantity: 1 }] }))
      .status,
    409,
  );
  const approved = await (await quote(manager, trade)).json();
  assert.deepEqual(
    [
      approved.items[0].unitPrice,
      approved.total,
      approved.balance,
      approved.canSubmit,
    ],
    ["39.75", "79.50", "79.50", false],
  );
  assert.equal((await sale(manager, { ...trade, tender })).status, 409);
  assert.equal(await db.orderItem.count({ where: { variantId } }), 0);
  await db.productVariant.update({
    where: { id: variantId },
    data: { price: "51.25" },
  });
  assert.equal(
    (
      await sale(manager, {
        ...basket,
        discount,
        tender,
        expectedPricing: preview.pricingKey,
      })
    ).status,
    409,
  );
  assert.equal(
    await db.inventoryMovement.count({ where: { variantId, type: "SALE" } }),
    0,
  );
  const full = { ...trade, tender: { method: "CASH", amount: approved.total } };
  const confirmed = await (await quote(manager, full)).json();
  assert.equal(confirmed.canSubmit, true);
  const posted = await sale(manager, {
    ...full,
    expectedPricing: confirmed.pricingKey,
  });
  assert.equal(posted.status, 201);
  assert.equal((await posted.json()).total, confirmed.total);
});

test("cashier finds a posted sale by either exact reference without finding another branch's receipt", async () => {
  const input = {
    locationId,
    items: [{ variantId, quantity: 1 }],
    tender: { method: "CASH", amount: "10.00" },
  };
  const preview = await (await request("pos/quotes", cashier, input)).json();
  const sale = await request("pos/sales", cashier, {
    ...input,
    expectedPricing: preview.pricingKey,
  });
  assert.equal(sale.status, 201);
  const posted = await sale.json();
  assert.equal(posted.balance, preview.balance);
  for (const ref of [posted.receiptNumber, posted.orderNumber]) {
    const path = `admin/orders?reference=${ref.toLowerCase()}`;
    const list = await request(path, cashier);
    assert.equal(list.status, 200);
    assert.deepEqual(
      (await list.json()).items.map((o: { id: string }) => o.id),
      [posted.id],
    );
    assert.deepEqual(
      (await (await request(path, otherCashier)).json()).items,
      [],
    );
  }
  assert.deepEqual(
    (await (await request("admin/orders?reference=RCT-%25", cashier)).json())
      .items,
    [],
  );
});

test("counter reprints preserve the purchase and original tender through settlement and an approved refund", async () => {
  const key = randomUUID();
  const item = await db.productVariant.create({
    data: {
      sku: `RCT-${key}`,
      price: "50.25",
      attributes: { Texture: "Curly" },
      product: {
        create: {
          name: "Synthetic receipt item",
          description: "Disposable fixture",
          slug: `receipt-${key}`,
          published: true,
          category: { create: { name: "Receipt", slug: `receipt-${key}` } },
        },
      },
    },
  });
  await db.$transaction((tx) =>
    postMovement(tx, {
      locationId,
      variantId: item.id,
      quantityDelta: 2,
      type: "OPENING",
      reason: "Synthetic opening",
      referenceId: key,
    }),
  );
  const sale = await request("pos/sales", manager, {
    locationId,
    customerId,
    items: [{ variantId: item.id, quantity: 2 }],
    discount: { amount: "3.25", reason: "Internal approval" },
    tender: { amount: "20.25", method: "CASH" },
  });
  assert.equal(sale.status, 201);
  const { id, orderNumber, receiptNumber, paymentId } = await sale.json();
  const route = `admin/orders/${id}/receipt`;
  const read = async () => {
    const r = await request(route, cashier);
    assert.equal(r.status, 200);
    assert.match(r.headers.get("cache-control")!, /no-store/);
    return r.json();
  };
  const { issuedAt } = await db.saleReceipt.findUniqueOrThrow({
    where: { orderId: id },
  });
  const original = {
    receiptNumber,
    orderNumber,
    issuedAt: issuedAt.toISOString(),
    currency: "KES",
    subtotal: "100.50",
    discount: "3.25",
    total: "97.25",
    amountPaid: "20.25",
    balance: "77.00",
    items: [
      {
        name: "Synthetic receipt item",
        attributes: { Texture: "Curly" },
        sku: item.sku,
        quantity: 2,
        unitPrice: "50.25",
        lineTotal: "100.50",
      },
    ],
  };
  assert.deepEqual(await read(), {
    original,
    current: { laterPayments: "0.00", refunded: "0.00", balance: "77.00" },
  });
  assert.equal((await request(route, inventory)).status, 403);
  assert.equal((await request(route, otherCashier)).status, 404);
  const web = await db.order.create({
    data: {
      orderNumber: `HI-${key.replaceAll("-", "").slice(0, 24)}`,
      branchId,
      locationId,
      channel: "ONLINE",
      status: "PENDING_PAYMENT",
      currency: "KES",
      subtotal: "10",
      total: "10",
    },
  });
  assert.equal(
    (await request(`admin/orders/${web.id}/receipt`, cashier)).status,
    404,
  );
  await db.productVariant.update({
    where: { id: item.id },
    data: {
      sku: `NEW-${key}`,
      price: "200.00",
      attributes: { Texture: "Straight" },
      product: { update: { name: "New description" } },
    },
  });
  const paid = await request(`pos/sales/${id}/tenders`, cashier, {
    method: "CASH",
    amount: "77.00",
  });
  assert.equal(paid.status, 201);
  const refund = await request(`admin/payments/${paymentId}/refunds`, manager, {
    amount: "5.25",
    reason: "Internal review",
  });
  assert.equal(refund.status, 201);
  assert.deepEqual(await read(), {
    original,
    current: { laterPayments: "77.00", refunded: "0.00", balance: "0.00" },
  });
  const decision = await request(
    `admin/refunds/${(await refund.json()).id}`,
    await login("admin@example.test"),
    { decision: "APPROVED", reason: "Internal decision" },
    "PATCH",
  );
  assert.equal(decision.status, 200);
  assert.deepEqual(await read(), {
    original,
    current: { laterPayments: "77.00", refunded: "5.25", balance: "0.00" },
  });
  assert.equal(await db.payment.count({ where: { orderId: id } }), 2);
  assert.equal(
    await db.inventoryMovement.count({
      where: { variantId: item.id, type: "SALE" },
    }),
    1,
  );
});

test("a changed retry after a recorded sale is refused under its form key, unlike stale pricing; sale, tender, receipt and stock move once", async () => {
  const key = randomUUID();
  const item = await db.productVariant.create({
    data: {
      sku: `RETRY-${key}`,
      price: "50.25",
      product: {
        create: {
          name: "Synthetic retry item",
          description: "Disposable fixture",
          slug: `retry-${key}`,
          published: true,
          category: { create: { name: "Retry", slug: `retry-${key}` } },
        },
      },
    },
  });
  await db.$transaction((tx) =>
    postMovement(tx, {
      locationId,
      variantId: item.id,
      quantityDelta: 3,
      type: "OPENING",
      reason: "Synthetic opening",
      referenceId: key,
    }),
  );
  const quoted = async (basket: object) => ({
    ...basket,
    expectedPricing: (
      await (await request("pos/quotes", cashier, basket)).json()
    ).pricingKey as string,
  });
  const sell = async (form: string, data: object) => {
    const res = await request("pos/sales", cashier, data, "POST", form);
    return [res.status, await res.json()] as const;
  };
  const effects = async () => ({
    sales: (
      await db.order.findMany({
        where: { items: { some: { variantId: item.id } } },
        include: { payments: true, receipt: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      })
    ).map((o) => [
      o.id,
      o.payments.map((p) => p.amount.toFixed(2)),
      o.receipt?.receiptNumber,
    ]),
    moved: (
      await db.inventoryMovement.findMany({
        where: { variantId: item.id, type: "SALE" },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      })
    ).map((m) => [m.referenceId, m.quantityDelta]),
    onHand: (
      await db.inventoryBalance.findUniqueOrThrow({
        where: { variantId_locationId: { variantId: item.id, locationId } },
      })
    ).onHand,
  });

  // The register loses the first attempt's confirmation and staff resend the same form unchanged.
  const form = randomUUID();
  const first = await quoted({
    locationId,
    items: [{ variantId: item.id, quantity: 2 }],
    tender: { method: "CASH", amount: "100.50" },
  });
  const [[created, sale], resent] = await Promise.all([
    sell(form, first),
    sell(form, first),
  ]);
  assert.equal(created, 201);
  assert.deepEqual(resent, [201, sale]);
  const recorded = {
    sales: [[sale.id, ["100.50"], sale.receiptNumber]],
    moved: [[sale.id, -2]],
    onHand: 1,
  };
  assert.deepEqual(await effects(), recorded);
  // Changed details from that form are refused because its sale exists, not because of pricing.
  const [changed, refusal] = await sell(form, {
    ...first,
    tender: { method: "CASH", amount: "100.00" },
  });
  assert.deepEqual(
    [changed, refusal.message],
    [409, "Conflicting idempotency key"],
  );
  assert.deepEqual(await effects(), recorded);

  // Stale pricing records nothing, so the same form then records the corrected quote once.
  const next = {
    locationId,
    items: [{ variantId: item.id, quantity: 1 }],
    tender: { method: "CASH", amount: "50.25" },
  };
  const stale = await quoted(next);
  await db.productVariant.update({
    where: { id: item.id },
    data: { price: "52.25" },
  });
  const other = randomUUID();
  const [repriced, reason] = await sell(other, stale);
  assert.deepEqual(
    [repriced, reason.message],
    [
      409,
      "Basket pricing changed. Review the current quote before recording the sale.",
    ],
  );
  assert.deepEqual(await effects(), recorded);
  const [fixed, corrected] = await sell(other, await quoted(next));
  assert.deepEqual(
    [fixed, corrected.total, corrected.balance],
    [201, "52.25", "2.00"],
  );
  assert.deepEqual(await effects(), {
    sales: [
      ...recorded.sales,
      [corrected.id, ["50.25"], corrected.receiptNumber],
    ],
    moved: [...recorded.moved, [corrected.id, -1]],
    onHand: 0,
  });
});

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

function request(path: string, token: string, data?: unknown) {
  return fetch(`${base}/${path}`, {
    method: data === undefined ? "GET" : "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "idempotency-key": randomUUID(),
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

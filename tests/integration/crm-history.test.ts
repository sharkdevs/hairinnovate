import "reflect-metadata";
import assert from "node:assert/strict";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { Db } from "../../apps/api/src/db";
import { tokenHash } from "../../apps/api/src/auth/password";
import { JobService } from "../../apps/api/src/operations/jobs";
import { RelationshipService } from "../../apps/api/src/operations/relationships";
import type { Staff } from "../../apps/api/src/operations/db-helpers";

const db = new Db(),
  jobs = new JobService(db),
  crm = new RelationshipService(db);
const key = randomUUID().slice(0, 8),
  hex24 = () => randomBytes(12).toString("hex"),
  orderNumber = () => `HI-${hex24()}`;
const phoneBase = randomInt(10_000_000, 80_000_000);
const phone = (n: number) => `+2547${phoneBase + n}`;
const BASE = Date.UTC(2026, 0, 1, 12);
const stamp = `Archive ${key}`;
const perms = [
  "customers.manage",
  "communications.manage",
  "trade.manage",
  "prices.edit",
];
let desk: Staff, commsOnly: Staff, outsider: Staff;
let branchA: string, branchB: string, locationId: string, serviceTypeId: string;
let history: { id: string; name: string; phone: string };
const patrons: { id: string; name: string; phone: string }[] = [];
const orders: { id: string; orderNumber: string }[] = [];
const variantIds: string[] = [];
const archivedLists: string[] = [];
let threadId: string;

before(async () => {
  assertTestEnvironment(process.env);
  const org = await db.organisation.create({
    data: { code: `ch-${key}`, name: "Synthetic CRM history lab" },
  });
  const [a, b] = await Promise.all(
    ["A", "B"].map((code) =>
      db.branch.create({
        data: {
          code: `ch-${code}-${key}`,
          name: `Synthetic CRM ${code}`,
          organisationId: org.id,
        },
      }),
    ),
  );
  branchA = a.id;
  branchB = b.id;
  const role = async (codes: string[]) => {
    const rows = await Promise.all(
      codes.map((code) =>
        db.permission.upsert({
          where: { code },
          update: {},
          create: { code },
        }),
      ),
    );
    return db.role.create({
      data: {
        code: `ch-${randomUUID().slice(0, 10)}`,
        permissions: { create: rows.map((p) => ({ permissionId: p.id })) },
      },
    });
  };
  const staff = async (
    label: string,
    branchId: string,
    codes: string[],
  ): Promise<Staff> => {
    const { id: roleId } = await role(codes);
    const user = await db.user.create({
      data: {
        email: `${label}-${key}@example.invalid`,
        name: `Synthetic ${label}`,
        passwordHash: "unusable",
        branchId,
        roles: { create: { roleId } },
      },
    });
    return { id: user.id, branchId, permissions: codes };
  };
  [desk, commsOnly, outsider] = await Promise.all([
    staff("desk", branchA, perms),
    staff("comms", branchA, ["communications.manage"]),
    staff("outside", branchB, perms),
  ]);
  locationId = (
    await db.location.create({
      data: { code: `ch-${key}`, name: "Synthetic stockroom", branchId: a.id },
    })
  ).id;
  const type = await jobs.newType(desk, {
    name: `Synthetic CRM service ${key}`,
    kind: "SERVICE",
  });
  serviceTypeId = type.id;

  const people = Array.from({ length: 55 }, (_, i) => ({
    id: randomUUID(),
    name: `${stamp} ${String(i).padStart(2, "0")}`,
    phone: phone(i),
  }));
  const elsewhere = {
    id: randomUUID(),
    name: `${stamp} 99`,
    phone: phone(99),
  };
  history = {
    id: randomUUID(),
    name: `Synthetic history ${key}`,
    phone: phone(200),
  };
  await db.customer.createMany({ data: [...people, elsewhere, history] });
  await db.customerBranch.createMany({
    data: [
      ...[...people, history].map((p) => ({
        customerId: p.id,
        branchId: branchA,
      })),
      { customerId: elsewhere.id, branchId: branchB },
      { customerId: history.id, branchId: branchB },
    ],
  });
  patrons.push(...people);

  const fixture = (index: number, branchId: string, customerId: string) => ({
    id: randomUUID(),
    orderNumber: orderNumber(),
    createdAt: new Date(BASE + index * 60_000),
    branchId,
    locationId,
    customerId,
    channel: "POS" as const,
    status: "CONFIRMED" as const,
    currency: "KES",
    subtotal: "0",
    total: "0",
  });
  const mine = Array.from({ length: 55 }, (_, i) =>
    fixture(i, branchA, history.id),
  );
  orders.push(...mine);
  await db.order.createMany({
    data: [
      ...mine,
      fixture(100, branchB, history.id),
      fixture(101, branchA, patrons[0]!.id),
    ],
  });
  const product = await db.product.create({
    data: {
      name: "Synthetic wholesale material",
      slug: `test-ch-${key}`,
      description: "Synthetic fixture",
      category: {
        create: { slug: `test-ch-${key}`, name: "Synthetic wholesale" },
      },
    },
  });
  for (const n of [1, 2, 3]) {
    variantIds.push(
      (
        await db.productVariant.create({
          data: {
            productId: product.id,
            sku: `CH-${key}-${n}`,
            price: "99.99",
            currency: "KES",
          },
        })
      ).id,
    );
  }
});
after(async () => {
  try {
    await db.branch.updateMany({
      where: { id: { in: [branchA, branchB].filter(Boolean) } },
      data: { active: false },
    });
    await db.serviceType.updateMany({
      where: { id: serviceTypeId },
      data: { active: false },
    });
  } finally {
    await db.$disconnect();
  }
});

test("customer search reaches records past the first page and never crosses branches", async () => {
  const pages = [0, 20, 40].map((offset) =>
    crm.customers(desk, { q: stamp, limit: 20, offset }),
  );
  const [first, second, third] = await Promise.all(pages);
  assert.equal(first!.total, 55);
  assert.equal(first!.items.length, 20);
  assert.equal(first!.hasMore, true);
  assert.equal(second!.items.length, 20);
  assert.equal(third!.items.length, 15);
  assert.equal(third!.hasMore, false);
  const all = [...first!.items, ...second!.items, ...third!.items];
  assert.equal(new Set(all.map((c) => c.id)).size, 55);
  assert.deepEqual(
    all.map((c) => c.name),
    [...all.map((c) => c.name)].sort(),
  );
  assert.ok(!all.some((c) => c.name === `${stamp} 99`));

  // An older record is found directly, by name or by phone, without paging.
  const byName = await crm.customers(desk, { q: `${stamp} 54` });
  assert.deepEqual(
    byName.items.map((c) => c.id),
    [patrons[54]!.id],
  );
  const byPhone = await crm.customers(desk, { q: patrons[7]!.phone });
  assert.deepEqual(
    byPhone.items.map((c) => c.id),
    [patrons[7]!.id],
  );

  const other = await crm.customers(outsider, { q: stamp });
  assert.equal(other.total, 1);
  assert.equal(other.items[0]!.name, `${stamp} 99`);
  for (const read of [
    () => crm.profile(outsider, patrons[0]!.id),
    () => crm.customerOrders(outsider, patrons[0]!.id, {}),
    () => crm.customerJobs(outsider, patrons[0]!.id, {}),
  ])
    await assert.rejects(read(), /not found/i);
  await assert.rejects(
    async () => crm.customers(desk, { q: stamp, limit: 101 }),
    /Invalid request/,
  );
  await assert.rejects(
    async () => crm.customers(desk, { q: "x".repeat(81) }),
    /Invalid request/,
  );
});

test("a customer's older orders and jobs page and search within the branch", async () => {
  const first = await crm.customerOrders(desk, history.id, { limit: 20 });
  assert.equal(first.total, 55);
  assert.equal(first.items.length, 20);
  assert.equal(first.items[0]!.orderNumber, orders[54]!.orderNumber);
  const last = await crm.customerOrders(desk, history.id, {
    limit: 20,
    offset: 40,
  });
  assert.equal(last.items.length, 15);
  assert.equal(last.hasMore, false);
  assert.equal(last.items.at(-1)!.orderNumber, orders[0]!.orderNumber);
  const found = await crm.customerOrders(desk, history.id, {
    q: orders[0]!.orderNumber.toLowerCase(),
  });
  assert.deepEqual(
    found.items.map((o) => o.id),
    [orders[0]!.id],
  );
  // The other branch's order for the same person is not part of this branch's history.
  assert.equal((await crm.customerOrders(outsider, history.id, {})).total, 1);

  const [one, two] = await Promise.all(
    [1, 2].map((n) =>
      jobs.intake(desk, {
        itemDescription: `Synthetic history item ${n}`,
        conditionOnIntake: "Synthetic frayed edge",
        instructions: "Repair the edge",
        accessories: [],
        collectorName: "Test collector",
        customerId: history.id,
        serviceTypeId,
      }),
    ),
  );
  const page1 = await crm.customerJobs(desk, history.id, { limit: 1 });
  const page2 = await crm.customerJobs(desk, history.id, {
    limit: 1,
    offset: 1,
  });
  assert.equal(page1.total, 2);
  assert.equal(page1.hasMore, true);
  assert.equal(page2.hasMore, false);
  assert.deepEqual(
    [page1.items[0]!.id, page2.items[0]!.id].sort(),
    [one.id, two.id].sort(),
  );
  const byNumber = await crm.customerJobs(desk, history.id, {
    q: page2.items[0]!.jobNumber,
  });
  assert.equal(byNumber.items.length, 1);
  assert.equal((await crm.customerJobs(outsider, history.id, {})).total, 0);
});

test("conversation notes and links page, keep their kind, and an older order links by its HI- reference", async () => {
  const thread = await crm.openThread(desk, {
    name: history.name,
    phone: history.phone,
    channel: "WHATSAPP_MANUAL",
  });
  threadId = thread.id;
  assert.equal(thread.customerId, history.id);
  await db.conversationMessage.createMany({
    data: [
      ...Array.from({ length: 55 }, (_, i) => ({
        conversationId: thread.id,
        text: `Synthetic note ${i}`,
        actorId: desk.id,
        createdAt: new Date(BASE + i * 1000),
      })),
      {
        conversationId: thread.id,
        text: "Synthetic recorded enquiry",
        kind: "OFFLINE_ENQUIRY",
        actorId: desk.id,
        createdAt: new Date(BASE + 90_000),
      },
    ],
  });
  const notes = await crm.conversationMessages(desk, thread.id, { limit: 20 });
  assert.equal(notes.total, 56);
  assert.equal(notes.items[0]!.kind, "OFFLINE_ENQUIRY");
  const oldest = await crm.conversationMessages(desk, thread.id, {
    limit: 20,
    offset: 40,
  });
  assert.equal(oldest.items.length, 16);
  assert.ok(oldest.items.every((m) => m.kind === "MANUAL_NOTE"));
  assert.equal(oldest.items.at(-1)!.text, "Synthetic note 0");
  await assert.rejects(
    crm.conversationMessages(outsider, thread.id, {}),
    /not found/i,
  );

  const older = orders[0]!;
  const touch = await crm.link(desk, thread.id, {
    orderNumber: older.orderNumber.toUpperCase(),
    campaign: "older-sale",
  });
  assert.equal(touch.orderId, older.id);
  assert.equal(
    (
      await crm.link(desk, thread.id, {
        orderNumber: older.orderNumber,
        campaign: "older-sale",
      })
    ).id,
    touch.id,
  );
  const stranger = await db.order.findFirstOrThrow({
    where: { customerId: patrons[0]!.id },
    select: { orderNumber: true },
  });
  const elsewhere = await db.order.findFirstOrThrow({
    where: { customerId: history.id, branchId: branchB },
    select: { orderNumber: true },
  });
  for (const ref of [
    stranger.orderNumber,
    elsewhere.orderNumber,
    orderNumber(),
  ])
    await assert.rejects(
      crm.link(desk, thread.id, { orderNumber: ref }),
      /not found/i,
    );
  for (const bad of [
    {},
    { orderId: older.id, orderNumber: older.orderNumber },
    { orderNumber: "hi-123" },
    { orderNumber: `TEST-${hex24()}` },
  ])
    assert.throws(
      () => crm.link(desk, thread.id, bad),
      /Invalid request fields/,
    );
  await assert.rejects(
    crm.link(outsider, thread.id, { orderNumber: older.orderNumber }),
    /not found/i,
  );

  await db.attributionTouchpoint.createMany({
    data: orders.slice(1, 23).map((o, i) => ({
      customerId: history.id,
      conversationId: thread.id,
      orderId: o.id,
      source: "whatsapp",
      medium: "staff-assisted",
      actorId: desk.id,
      createdAt: new Date(BASE + (i + 1) * 1000),
    })),
  });
  const links = await crm.conversationLinks(desk, thread.id, {
    limit: 20,
    offset: 20,
  });
  assert.equal(links.total, 23);
  assert.equal(links.items.length, 3);
  assert.ok(
    links.items.every((l) => /^HI-[0-9a-f]{24}$/.test(l.order.orderNumber)),
  );

  const choices = await crm.conversationOrders(desk, thread.id, {
    limit: 20,
    offset: 40,
  });
  assert.equal(choices.total, 55);
  assert.equal(choices.items.length, 15);
  // The oldest 15 are linked (one through the service, the rest in bulk); the newest page has none.
  assert.ok(choices.items.every((o) => o.linked));
  const newest = await crm.conversationOrders(desk, thread.id, { limit: 20 });
  assert.ok(newest.items.every((o) => !o.linked));
  const lookup = await crm.conversationOrders(desk, thread.id, {
    q: older.orderNumber.toLowerCase(),
  });
  assert.deepEqual(
    lookup.items.map((o) => [o.id, o.linked]),
    [[older.id, true]],
  );
  await assert.rejects(
    crm.conversationOrders(outsider, thread.id, {}),
    /not found/i,
  );
  const searched = await crm.threads(desk, { q: history.phone });
  assert.deepEqual(
    searched.items.map((t) => t.id),
    [thread.id],
  );
  assert.equal((await crm.threads(outsider, { q: history.phone })).total, 0);
});

test("older trade lists and accounts are searchable past the first page", async () => {
  const names = Array.from(
    { length: 25 },
    (_, i) => `Archive list ${key} ${String(i).padStart(2, "0")}`,
  );
  await db.priceList.createMany({ data: names.map((name) => ({ name })) });
  const created = await db.priceList.findMany({
    where: { name: { in: names } },
    select: { id: true },
  });
  archivedLists.push(...created.map((l) => l.id));
  await db.tradePriceList.createMany({
    data: archivedLists.map((priceListId) => ({
      priceListId,
      branchId: branchA,
      minimumUnits: 1,
    })),
  });
  const [l1, l2] = await Promise.all(
    [0, 20].map((offset) =>
      crm.lists(desk, { q: `Archive list ${key}`, limit: 20, offset }),
    ),
  );
  assert.equal(l1!.total, 25);
  assert.equal(l1!.items.length, 20);
  assert.equal(l2!.items.length, 5);
  assert.equal(new Set([...l1!.items, ...l2!.items].map((l) => l.id)).size, 25);
  assert.deepEqual(
    [...l1!.items, ...l2!.items].map((l) => l.priceList.name),
    [...names],
  );
  const base = await crm.baseLists(desk, {
    q: `Archive list ${key} 24`,
  });
  assert.deepEqual(
    base.items.map((l) => l.name),
    [names[24]],
  );
  assert.equal(
    (await crm.lists(outsider, { q: `Archive list ${key}` })).total,
    0,
  );
  assert.equal(
    (await crm.baseLists(outsider, { q: `Archive list ${key}` })).total,
    0,
  );

  const trade = await db.tradePriceList.findFirstOrThrow({
    where: { priceListId: archivedLists[0]! },
  });
  await db.tradeAccount.createMany({
    data: patrons.slice(0, 25).map((p, i) => ({
      customerId: p.id,
      priceListId: trade.id,
      businessName: `Archive salon ${key} ${String(i).padStart(2, "0")}`,
      createdAt: new Date(BASE + i * 60_000),
    })),
  });
  const a1 = await crm.accounts(desk, {
    q: `Archive salon ${key}`,
    limit: 20,
  });
  const a2 = await crm.accounts(desk, {
    q: `Archive salon ${key}`,
    limit: 20,
    offset: 20,
  });
  assert.equal(a1.total, 25);
  assert.equal(a1.items.length, 20);
  assert.equal(a2.items.length, 5);
  assert.equal(a1.items[0]!.businessName, `Archive salon ${key} 24`);
  assert.equal(a2.items.at(-1)!.businessName, `Archive salon ${key} 00`);
  assert.equal(a1.items[0]!.customer.name, patrons[24]!.name);
  assert.equal(a1.items[0]!.priceList.priceList.name, names[0]);
  const byContact = await crm.accounts(desk, { q: patrons[3]!.phone });
  assert.deepEqual(
    byContact.items.map((a) => a.customerId),
    [patrons[3]!.id],
  );
  assert.equal(
    (await crm.accounts(outsider, { q: `Archive salon ${key}` })).total,
    0,
  );
  // A screen returning to a record it just saved asks for it by id: reached past the first page, never across branches.
  const lastList = l2!.items.at(-1)!,
    lastBase = base.items[0]!,
    oldest = a2.items.at(-1)!;
  assert.deepEqual(
    (await crm.lists(desk, { id: lastList.id })).items.map((l) => l.id),
    [lastList.id],
  );
  assert.deepEqual(
    (await crm.baseLists(desk, { id: lastBase.id })).items.map((l) => l.id),
    [lastBase.id],
  );
  assert.deepEqual(
    (await crm.accounts(desk, { id: oldest.id })).items.map((a) => a.id),
    [oldest.id],
  );
  assert.equal((await crm.lists(outsider, { id: lastList.id })).total, 0);
  assert.equal((await crm.baseLists(outsider, { id: lastBase.id })).total, 0);
  assert.equal((await crm.accounts(outsider, { id: oldest.id })).total, 0);
  await assert.rejects(crm.accounts(desk, { id: "not-an-id" }));
});

test("a base list prices several distinct SKUs with their own minimums, repeatably, and never at zero", async () => {
  const lines = variantIds.map((variantId, i) => ({
    variantId,
    price: ["40.00", "55.50", "70.25"][i]!,
    minimumQuantity: [2, 5, 10][i]!,
  }));
  const created = await crm.createBaseList(desk, {
    name: `Wholesale ${key}`,
    currency: "KES",
    items: lines,
  });
  assert.equal(created.items.length, 3);
  const listed = await crm.baseLists(desk, { q: `Wholesale ${key}` });
  assert.deepEqual(
    listed.items[0]!.items.map((i) => [
      i.variantId,
      i.price.toFixed(2),
      i.minimumQuantity,
    ]).sort(),
    lines.map((l) => [l.variantId, l.price, l.minimumQuantity]).sort(),
  );
  assert.ok(
    listed.items[0]!.items.every((i) => i.variant.sku.startsWith(`CH-${key}-`)),
  );
  const tradeList = await crm.list(desk, {
    priceListId: created.id,
    minimumUnits: 3,
  });
  const account = await crm.account(desk, {
    customerId: history.id,
    priceListId: tradeList.id,
    businessName: `Synthetic wholesale ${key}`,
  });
  await crm.setAccount(desk, account.id, { status: "APPROVED" });
  const price = async (n: number, quantity: string) =>
    (
      await crm.price(desk, history.id, variantIds[n]!, quantity)
    ).unitPrice.toFixed(2);
  // The effective minimum is the larger of the SKU minimum and the list minimum.
  for (let round = 0; round < 2; round++) {
    assert.equal(await price(0, "3"), "40.00");
    assert.equal(await price(1, "5"), "55.50");
    assert.equal(await price(2, "10"), "70.25");
  }
  await assert.rejects(price(0, "2"), /minimum/);
  await assert.rejects(price(1, "4"), /minimum/);
  await assert.rejects(price(2, "9"), /minimum/);

  for (const price of ["0", "0.0", "0.00"])
    assert.throws(
      () =>
        crm.createBaseList(desk, {
          name: `Zero ${key} ${price}`,
          currency: "KES",
          items: [{ variantId: variantIds[0], price, minimumQuantity: 1 }],
        }),
      /Invalid request fields/,
    );
  assert.throws(
    () =>
      crm.createBaseList(desk, {
        name: `Duplicate ${key}`,
        currency: "KES",
        items: [lines[0], lines[0]],
      }),
    /Invalid request fields/,
  );

  // A zero line that predates the rule is still never selected.
  const legacy = await crm.createBaseList(desk, {
    name: `Legacy ${key}`,
    currency: "KES",
    items: [{ variantId: variantIds[0], price: "1.00", minimumQuantity: 1 }],
  });
  await db.priceListItem.update({
    where: {
      priceListId_variantId: {
        priceListId: legacy.id,
        variantId: variantIds[0]!,
      },
    },
    data: { price: "0" },
  });
  const legacyTrade = await crm.list(desk, {
    priceListId: legacy.id,
    minimumUnits: 1,
  });
  const legacyCustomer = patrons[30]!;
  const legacyAccount = await crm.account(desk, {
    customerId: legacyCustomer.id,
    priceListId: legacyTrade.id,
    businessName: `Legacy salon ${key}`,
  });
  await crm.setAccount(desk, legacyAccount.id, { status: "APPROVED" });
  await assert.rejects(
    crm.price(desk, legacyCustomer.id, variantIds[0]!, "1"),
    /No approved trade price/,
  );
});

test("HTTP routes keep the new history reads behind the matching permissions and branch", async () => {
  const { makeApp } = await import("../../apps/api/src/application");
  const token = async (userId: string) => {
    const raw = randomBytes(32).toString("base64url");
    await db.staffSession.create({
      data: {
        userId,
        tokenHash: tokenHash(raw),
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    return raw;
  };
  const [lead, comms, other] = await Promise.all([
    token(desk.id),
    token(commsOnly.id),
    token(outsider.id),
  ]);
  const app = await makeApp();
  try {
    await app.listen(0, "127.0.0.1");
    const base = `${await app.getUrl()}/api/v1`;
    const send = (
      route: string,
      bearer?: string,
      init: { method?: string; body?: unknown } = {},
    ) =>
      fetch(base + route, {
        method: init.method ?? "GET",
        headers: {
          ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
          ...(init.body ? { "Content-Type": "application/json" } : {}),
        },
        ...(init.body ? { body: JSON.stringify(init.body) } : {}),
      });
    const routes = [
      `/admin/customers/${history.id}`,
      `/admin/customers/${history.id}/orders`,
      `/admin/customers/${history.id}/jobs`,
      `/admin/conversations/${threadId}`,
      `/admin/conversations/${threadId}/messages`,
      `/admin/conversations/${threadId}/links`,
      `/admin/conversations/${threadId}/orders`,
      "/admin/trade/accounts",
      "/admin/trade/price-lists",
      "/admin/trade/base-price-lists",
    ];
    for (const route of routes)
      assert.equal((await send(route)).status, 401, route);

    const orderPage = await send(
      `/admin/customers/${history.id}/orders?limit=5&offset=50&q=HI-`,
      lead,
    );
    assert.equal(orderPage.status, 200);
    const body = (await orderPage.json()) as {
      items: unknown[];
      total: number;
      hasMore: boolean;
    };
    assert.equal(body.total, 55);
    assert.equal(body.items.length, 5);
    assert.equal(body.hasMore, false);
    assert.equal(
      (await send(`/admin/customers/${history.id}/jobs`, lead)).status,
      200,
    );
    assert.equal(
      (await send(`/admin/customers/${history.id}/orders?limit=101`, lead))
        .status,
      400,
    );
    assert.equal(
      (
        await send(
          `/admin/customers/${history.id}/orders?q=${"x".repeat(81)}`,
          lead,
        )
      ).status,
      400,
    );

    // Inbox access alone does not grant access to the customer profile or order history.
    assert.equal(
      (await send(`/admin/conversations/${threadId}`, comms)).status,
      200,
    );
    assert.equal(
      (await send(`/admin/customers/${history.id}`, comms)).status,
      403,
    );
    for (const route of ["messages", "links"])
      assert.equal(
        (await send(`/admin/conversations/${threadId}/${route}`, comms)).status,
        200,
        route,
      );
    assert.equal(
      (await send(`/admin/conversations/${threadId}/orders`, comms)).status,
      403,
    );
    assert.equal(
      (await send(`/admin/conversations/${threadId}/orders`, lead)).status,
      200,
    );
    assert.equal((await send("/admin/trade/accounts", comms)).status, 403);
    assert.equal(
      (await send(`/admin/customers/${history.id}/orders`, comms)).status,
      403,
    );

    for (const route of [
      `/admin/customers/${patrons[0]!.id}`,
      `/admin/customers/${patrons[0]!.id}/orders`,
      `/admin/customers/${patrons[0]!.id}/jobs`,
      `/admin/conversations/${threadId}`,
      `/admin/conversations/${threadId}/messages`,
      `/admin/conversations/${threadId}/links`,
      `/admin/conversations/${threadId}/orders`,
    ])
      assert.equal((await send(route, other)).status, 404, route);
    const otherView = await send(
      `/admin/customers/${history.id}/orders`,
      other,
    );
    assert.equal(otherView.status, 200);
    assert.equal(((await otherView.json()) as { total: number }).total, 1);
    assert.equal(
      (await send(`/admin/customers/${randomUUID()}/orders`, lead)).status,
      404,
    );

    const link = (body: unknown, bearer = lead) =>
      send(`/admin/conversations/${threadId}/orders`, bearer, {
        method: "POST",
        body,
      });
    const second = orders[1]!;
    assert.equal((await link({ orderNumber: second.orderNumber })).status, 201);
    assert.equal(
      (await link({ orderId: second.id, orderNumber: second.orderNumber }))
        .status,
      400,
    );
    assert.equal((await link({ orderNumber: orderNumber() })).status, 404);
    assert.equal(
      (await link({ orderNumber: second.orderNumber }, other)).status,
      404,
    );

    const zero = await send("/admin/trade/base-price-lists", lead, {
      method: "POST",
      body: {
        name: `Zero over HTTP ${key}`,
        currency: "KES",
        items: [
          { variantId: variantIds[0], price: "0.00", minimumQuantity: 1 },
        ],
      },
    });
    assert.equal(zero.status, 400);
    const accounts = await send(
      `/admin/trade/accounts?q=Archive%20salon%20${key}&limit=5`,
      lead,
    );
    assert.equal(accounts.status, 200);
    assert.equal(((await accounts.json()) as { total: number }).total, 25);
    assert.equal(
      (await send("/admin/trade/accounts?id=not-an-id", lead)).status,
      400,
    );
  } finally {
    await app.close();
  }
});

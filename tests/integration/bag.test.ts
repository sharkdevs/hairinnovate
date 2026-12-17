import { strict as assert } from "node:assert";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { PrismaClient } from "@prisma/client";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { postMovement } from "../../apps/api/src/inventory/ledger";
import { CommerceService } from "../../apps/api/src/commerce/commerce.service";

const db = new PrismaClient();
const service = new CommerceService(db);
let branchId: string,
  locationId: string,
  otherLocationId: string,
  staffId: string,
  productId: string;
const priorEnv = Object.fromEntries(
  [
    "NODE_ENV",
    "PILOT_LOCATION_CODE",
    "COMMERCE_TEST_CALLBACK_SECRET",
    "COMMERCE_TEST_DELIVERY_FEE_KES",
  ].map((key) => [key, process.env[key]]),
);

before(async () => {
  assertTestEnvironment(process.env);
  process.env.NODE_ENV = "test";
  process.env.COMMERCE_TEST_CALLBACK_SECRET = randomBytes(32).toString("hex");
  delete process.env.COMMERCE_TEST_DELIVERY_FEE_KES;
  const suffix = randomUUID();
  const org = await db.organisation.create({
    data: { name: "Synthetic bag review organisation", code: `BG-${suffix}` },
  });
  branchId = (
    await db.branch.create({
      data: {
        organisationId: org.id,
        name: "Synthetic bag pilot",
        code: `BG-${suffix}`,
      },
    })
  ).id;
  const pilot = await db.location.create({
    data: { branchId, name: "Synthetic pilot shop", code: `BG-${suffix}` },
  });
  locationId = pilot.id;
  process.env.PILOT_LOCATION_CODE = pilot.code;
  otherLocationId = (
    await db.location.create({
      data: { branchId, name: "Synthetic back room", code: `BB-${suffix}` },
    })
  ).id;
  staffId = (
    await db.user.create({
      data: {
        branchId,
        name: "Synthetic stock clerk",
        email: `bag-${suffix}@example.invalid`,
        passwordHash: "no-login",
      },
    })
  ).id;
  const category = await db.category.create({
    data: { name: "Synthetic bag review", slug: `bag-${suffix}` },
  });
  productId = (
    await db.product.create({
      data: {
        categoryId: category.id,
        name: "Synthetic bag item",
        slug: `bag-${suffix}`,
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

async function variant(price: string, units: number, at = locationId) {
  const v = await db.productVariant.create({
    data: { productId, sku: `BAG-${randomUUID()}`, price },
  });
  await move(v.id, units, "OPENING", at);
  return v;
}
function move(
  variantId: string,
  quantityDelta: number,
  type: "OPENING" | "ADJUSTMENT" = "ADJUSTMENT",
  at = locationId,
  bucket?: "UNAVAILABLE",
) {
  return db.$transaction((tx) =>
    postMovement(tx, {
      variantId,
      locationId: at,
      quantityDelta,
      type,
      bucket,
      actorId: type === "ADJUSTMENT" ? staffId : undefined,
      reason: "Synthetic bag review movement",
      referenceId: randomUUID(),
    }),
  );
}
async function bag(lines: [string, number][]) {
  const cart = await service.createCart({});
  for (const [variantId, quantity] of lines)
    await service.setItem(cart.id, cart.cartToken, { variantId, quantity });
  return cart;
}
const guestBody = (cartId: string, reviewKey: string) => ({
  cartId,
  reviewKey,
  customer: { name: "Synthetic bag guest", phone: "+254711000000" },
  fulfilment: { method: "PICKUP" },
  paymentMethod: "TEST",
});
async function buyer(status: "APPROVED" | "PENDING", priceListId: string) {
  const customer = await db.customer.create({
    data: {
      name: `Synthetic bag buyer ${status}`,
      phone: `+2547${randomBytes(4).readUInt32BE() % 100000000}`.padEnd(
        13,
        "0",
      ),
      branches: { create: { branchId } },
    },
  });
  const token = randomBytes(32).toString("base64url");
  await db.customerSession.create({
    data: {
      customerId: customer.id,
      tokenHash: createHash("sha256").update(token).digest("hex"),
      expiresAt: new Date(Date.now() + 3600000),
    },
  });
  await db.tradeAccount.create({
    data: {
      customerId: customer.id,
      priceListId,
      businessName: `Synthetic ${status} trade`,
      status,
      ...(status === "APPROVED"
        ? { approverId: staffId, approvedAt: new Date() }
        : {}),
    },
  });
  return token;
}

test("the bag reports pilot-location sellable units without binding them to the review or reserving, and keeps an over-quantity bag intact", async () => {
  const v = await variant("40.00", 5);
  await move(v.id, 9, "OPENING", otherLocationId);
  await move(v.id, 1, "ADJUSTMENT", locationId, "UNAVAILABLE");
  const holder = await bag([[v.id, 1]]);
  await service.checkout(
    holder.cartToken,
    randomUUID(),
    guestBody(
      holder.id,
      (await service.cart(holder.id, holder.cartToken)).review.PICKUP.key,
    ),
  );
  // onHand 6 − reserved 1 − unavailable 1; the back room is not the pilot location.
  const cart = await bag([[v.id, 6]]);
  const first = await service.cart(cart.id, cart.cartToken);
  assert.deepEqual(first.stock, [{ variantId: v.id, available: 4 }]);
  assert.equal(first.items[0]?.quantity, 6);
  await move(v.id, 1);
  const second = await service.cart(cart.id, cart.cartToken);
  assert.deepEqual(second.stock, [{ variantId: v.id, available: 5 }]);
  assert.equal(second.review.PICKUP.key, first.review.PICKUP.key);
  const reserved = async () =>
    (
      await db.inventoryBalance.findUniqueOrThrow({
        where: { variantId_locationId: { variantId: v.id, locationId } },
      })
    ).reserved;
  assert.equal(await reserved(), 1);
  await assert.rejects(
    service.checkout(
      cart.cartToken,
      randomUUID(),
      guestBody(cart.id, second.review.PICKUP.key),
    ),
    /Insufficient stock/,
  );
  assert.equal(await db.order.count({ where: { cartId: cart.id } }), 0);
  assert.equal(await reserved(), 1);
  const kept = await service.cart(cart.id, cart.cartToken);
  assert.equal(kept.items[0]?.quantity, 6);
  await service.setItem(cart.id, cart.cartToken, {
    variantId: v.id,
    quantity: 5,
  });
  const corrected = await service.cart(cart.id, cart.cartToken);
  assert.notEqual(corrected.review.PICKUP.key, second.review.PICKUP.key);
  await assert.rejects(
    service.checkout(
      cart.cartToken,
      randomUUID(),
      guestBody(cart.id, second.review.PICKUP.key),
    ),
    /review/i,
  );
  const order = await service.checkout(
    cart.cartToken,
    randomUUID(),
    guestBody(cart.id, corrected.review.PICKUP.key),
  );
  assert.equal(order.total, "200.00");
  assert.equal(await reserved(), 6);
});

test("an approved buyer sees their own minimum per line while valid trade lines stay priced; retail and unapproved views never carry trade terms", async () => {
  const below = await variant("90.00", 6),
    valid = await variant("80.00", 6);
  const list = await db.priceList.create({
    data: {
      name: `Synthetic bag trade ${randomUUID()}`,
      items: {
        create: [
          { variantId: below.id, price: "61.25", minimumQuantity: 3 },
          { variantId: valid.id, price: "55.00", minimumQuantity: 1 },
        ],
      },
    },
  });
  const tier = await db.tradePriceList.create({
    data: { branchId, priceListId: list.id, minimumUnits: 2 },
  });
  const approved = await buyer("APPROVED", tier.id),
    pending = await buyer("PENDING", tier.id);
  const cart = await bag([
    [below.id, 1],
    [valid.id, 2],
  ]);
  const quote = await service.tradeCart(cart.id, cart.cartToken, approved);
  assert.deepEqual(
    quote.items.map((i) => [i.variantId, i.unitPrice, i.lineTotal]),
    [[valid.id, "55.00", "110.00"]],
  );
  assert.deepEqual(
    quote.tradeIssues?.map((i) => ({
      variantId: i.variantId,
      reason: i.reason,
      minimum: "minimum" in i ? i.minimum : undefined,
      unitPrice: "unitPrice" in i ? i.unitPrice : undefined,
      quantity: i.quantity,
    })),
    [
      {
        variantId: below.id,
        reason: "BELOW_MINIMUM",
        minimum: 3,
        unitPrice: "61.25",
        quantity: 1,
      },
    ],
  );
  assert.deepEqual(
    new Set(quote.stock.map((s) => s.variantId)),
    new Set([below.id, valid.id]),
  );
  await assert.rejects(
    service.checkoutTrade(cart.cartToken, approved, randomUUID(), {
      cartId: cart.id,
      reviewKey: quote.review.PICKUP.key,
      fulfilment: { method: "PICKUP" },
      paymentMethod: "TEST",
    }),
    /minimum/i,
  );
  assert.equal(await db.order.count({ where: { cartId: cart.id } }), 0);
  const retail = await service.cart(cart.id, cart.cartToken);
  assert.ok(!("tradeIssues" in retail));
  const other = await service.tradeCart(cart.id, cart.cartToken, pending);
  assert.deepEqual(
    other.tradeIssues?.map((i) => i.reason),
    ["NO_TRADE_PRICE", "NO_TRADE_PRICE"],
  );
  assert.equal(other.items.length, 0);
  for (const view of [retail, other])
    assert.doesNotMatch(JSON.stringify(view), /minimum|61\.25|55\.00/);
  await service.setItem(cart.id, cart.cartToken, {
    variantId: below.id,
    quantity: 3,
  });
  const ready = await service.tradeCart(cart.id, cart.cartToken, approved);
  assert.deepEqual(ready.tradeIssues, []);
  const placed = await service.checkoutTrade(
    cart.cartToken,
    approved,
    randomUUID(),
    {
      cartId: cart.id,
      reviewKey: ready.review.PICKUP.key,
      fulfilment: { method: "PICKUP" },
      paymentMethod: "TEST",
    },
  );
  assert.equal(placed.total, "293.75");
});

test("private tracking carries the reviewed delivery breakdown but not the address", async () => {
  const v = await variant("33.40", 2);
  const cart = await bag([[v.id, 2]]);
  assert.equal(
    (await service.cart(cart.id, cart.cartToken)).review.DELIVERY,
    null,
  );
  process.env.COMMERCE_TEST_DELIVERY_FEE_KES = "12.35";
  try {
    const review = (await service.cart(cart.id, cart.cartToken)).review;
    assert.deepEqual(
      { fee: review.DELIVERY?.fee, total: review.DELIVERY?.total },
      { fee: "12.35", total: "79.15" },
    );
    const order = await service.checkout(cart.cartToken, randomUUID(), {
      ...guestBody(cart.id, review.DELIVERY!.key),
      fulfilment: { method: "DELIVERY", address: "Synthetic Lane 4" },
    });
    const view = await service.lookup(order.orderNumber, order.lookupToken);
    assert.deepEqual(
      {
        method: view.fulfilmentMethod,
        subtotal: view.subtotal,
        fee: view.deliveryFee,
        total: view.total,
      },
      { method: "DELIVERY", subtotal: "66.80", fee: "12.35", total: "79.15" },
    );
    assert.doesNotMatch(JSON.stringify(view), /Synthetic Lane/);
  } finally {
    delete process.env.COMMERCE_TEST_DELIVERY_FEE_KES;
  }
});

test("a lost checkout confirmation is returned once by the exact retry; a changed retry or concurrent tab places nothing more, and the bag reports only that it was submitted", async () => {
  const v = await variant("25.00", 4);
  const cart = await bag([[v.id, 2]]);
  const before = await service.cart(cart.id, cart.cartToken);
  assert.equal(before.submitted, false);
  const body = guestBody(cart.id, before.review.PICKUP.key);
  const changed = {
    ...body,
    customer: { ...body.customer, name: "Synthetic other tab" },
  };
  // Two tabs submit together with the storefront's bag-scoped key. The cart lock admits one.
  const outcomes = await Promise.allSettled([
    service.checkout(cart.cartToken, cart.id, body),
    service.checkout(cart.cartToken, cart.id, changed),
  ]);
  const won = outcomes.findIndex((o) => o.status === "fulfilled");
  assert.ok(won >= 0);
  const lost = outcomes[1 - won]!;
  assert.equal(lost.status, "rejected");
  assert.match(
    String((lost as PromiseRejectedResult).reason),
    /Conflicting idempotency key/,
  );
  const placed = (
    outcomes[won] as PromiseFulfilledResult<
      Awaited<ReturnType<typeof service.checkout>>
    >
  ).value;
  const [same, other] = won === 0 ? [body, changed] : [changed, body];

  // The response was lost: the same input retrieves the original result, a changed one is refused.
  assert.deepEqual(
    await service.checkout(cart.cartToken, cart.id, same),
    placed,
  );
  await assert.rejects(
    service.checkout(cart.cartToken, cart.id, other),
    /Conflicting idempotency key/,
  );
  await assert.rejects(
    service.setItem(cart.id, cart.cartToken, { variantId: v.id, quantity: 1 }),
    /already been checked out/,
  );
  const after = await service.cart(cart.id, cart.cartToken);
  assert.equal(after.submitted, true);
  assert.deepEqual(
    after.items.map((i) => [i.variantId, i.quantity]),
    [[v.id, 2]],
  );
  const exposed = JSON.stringify(after);
  for (const secret of [placed.orderNumber, placed.lookupToken])
    assert.ok(!exposed.includes(secret));

  const orders = await db.order.findMany({
    where: { cartId: cart.id },
    select: { id: true, orderNumber: true, contactName: true },
  });
  assert.deepEqual(
    orders.map((o) => [o.orderNumber, o.contactName]),
    [[placed.orderNumber, same.customer.name]],
  );
  const holds = await db.stockReservation.findMany({
    where: { orderId: orders[0]!.id },
    select: { variantId: true, quantity: true, status: true },
  });
  assert.deepEqual(holds, [{ variantId: v.id, quantity: 2, status: "ACTIVE" }]);
  const balance = await db.inventoryBalance.findUniqueOrThrow({
    where: { variantId_locationId: { variantId: v.id, locationId } },
    select: { reserved: true },
  });
  assert.equal(balance.reserved, 2);
});

test("a trade bag reports submission to its buyer, and a lost trade confirmation is retrieved only by the exact retry", async () => {
  const v = await variant("70.00", 5);
  const list = await db.priceList.create({
    data: {
      name: `Synthetic lost trade ${randomUUID()}`,
      items: {
        create: [{ variantId: v.id, price: "52.00", minimumQuantity: 1 }],
      },
    },
  });
  const tier = await db.tradePriceList.create({
    data: { branchId, priceListId: list.id, minimumUnits: 1 },
  });
  const buyerToken = await buyer("APPROVED", tier.id);
  const cart = await bag([[v.id, 3]]);
  const quote = await service.tradeCart(cart.id, cart.cartToken, buyerToken);
  assert.equal(quote.submitted, false);
  const body = {
    cartId: cart.id,
    reviewKey: quote.review.PICKUP.key,
    fulfilment: { method: "PICKUP" },
    paymentMethod: "TEST",
  };
  const placed = await service.checkoutTrade(
    cart.cartToken,
    buyerToken,
    cart.id,
    body,
  );
  assert.deepEqual(
    await service.checkoutTrade(cart.cartToken, buyerToken, cart.id, body),
    placed,
  );
  const retail = await service.cart(cart.id, cart.cartToken);
  await assert.rejects(
    service.checkout(
      cart.cartToken,
      cart.id,
      guestBody(cart.id, retail.review.PICKUP.key),
    ),
    /Conflicting idempotency key/,
  );
  assert.equal(retail.submitted, true);
  assert.equal(
    (await service.tradeCart(cart.id, cart.cartToken, buyerToken)).submitted,
    true,
  );
  assert.equal(await db.order.count({ where: { cartId: cart.id } }), 1);
  assert.equal(placed.total, "156.00");
  const history = await service.buyerOrders(buyerToken, {});
  assert.equal(history.items[0]?.channel, "TRADE");
  assert.equal(history.items[0]?.total, "156.00");
});

test("only verified checkouts appear in account history, even for the same contact and an approved trade buyer", async () => {
  const v = await variant("70.00", 20);
  const list = await db.priceList.create({
    data: {
      name: `Synthetic retail ${randomUUID()}`,
      items: {
        create: { variantId: v.id, price: "52.00", minimumQuantity: 1 },
      },
    },
  });
  const tier = await db.tradePriceList.create({
    data: { branchId, priceListId: list.id, minimumUnits: 1 },
  });
  const token = await buyer("APPROVED", tier.id);
  const other = await buyer("PENDING", tier.id);
  const profile = await service.account(token);
  const guest = await bag([[v.id, 1]]);
  const review = await service.cart(guest.id, guest.cartToken);
  const anonymous = await service.checkout(guest.cartToken, guest.id, {
    ...guestBody(guest.id, review.review.PICKUP.key),
    customer: { name: "Synthetic guest", phone: profile.phone },
  });
  const samePhone = await db.order.findUniqueOrThrow({
    where: { cartId: guest.id },
  });
  assert.equal(samePhone.customerId, profile.id);
  await db.order.create({
    data: {
      orderNumber: `HI-${randomBytes(12).toString("hex")}`,
      channel: "POS",
      status: "COMPLETED",
      customerId: profile.id,
      branchId,
      locationId,
      currency: "KES",
      subtotal: "70.00",
      total: "70.00",
    },
  });
  assert.equal((await service.buyerOrders(token, {})).total, 0);
  const cart = await bag([[v.id, 2]]);
  const retail = await service.cart(cart.id, cart.cartToken);
  const input = {
    cartId: cart.id,
    reviewKey: retail.review.PICKUP.key,
    accountKey: profile.accountKey,
    fulfilment: { method: "PICKUP" },
    paymentMethod: "TEST",
  };
  const place = (session = token) =>
    service.checkoutAccount(cart.cartToken, session, cart.id, input);
  await assert.rejects(place(other), /account/i);
  await assert.rejects(
    async () =>
      service.checkoutAccount(cart.cartToken, token, cart.id, {
        ...input,
        customer: { name: "Override", phone: profile.phone },
      }),
    /Invalid commerce/,
  );
  const [placed, replay] = await Promise.all([place(), place()]);
  assert.deepEqual(placed, replay);
  assert.equal(placed.total, "140.00");
  const saved = await db.order.findUniqueOrThrow({
    where: { cartId: cart.id },
  });
  assert.equal(saved.channel, "ONLINE");
  assert.equal(saved.contactName, profile.name);
  assert.equal(saved.contactPhone, profile.phone);
  assert.equal(saved.verifiedBuyerId, profile.id);
  assert.equal(
    await db.stockReservation.count({ where: { orderId: saved.id } }),
    1,
  );
  await assert.rejects(place(other), /conflict/i);
  const trade = await bag([[v.id, 1]]);
  const terms = await service.tradeCart(trade.id, trade.cartToken, token);
  const wholesale = await service.checkoutTrade(
    trade.cartToken,
    token,
    trade.id,
    {
      cartId: trade.id,
      reviewKey: terms.review.PICKUP.key,
      fulfilment: input.fulfilment,
      paymentMethod: "TEST",
    },
  );
  const first = await service.buyerOrders(token, { limit: "1" });
  const second = await service.buyerOrders(token, { limit: "1", offset: "1" });
  assert.equal(first.total, 2);
  assert.equal(first.hasMore, true);
  assert.equal(second.hasMore, false);
  assert.deepEqual(
    new Set([...first.items, ...second.items].map((o) => o.orderNumber)),
    new Set([placed.orderNumber, wholesale.orderNumber]),
  );
  assert.equal((await service.buyerOrders(other, {})).total, 0);
  assert.deepEqual(Object.keys(first.items[0]!).sort(), [
    "channel",
    "createdAt",
    "currency",
    "items",
    "orderNumber",
    "paymentStatus",
    "status",
    "total",
  ]);
  assert.ok(
    !(
      "verifiedBuyerId" in
      (await service.lookup(placed.orderNumber, placed.lookupToken))
    ),
  );
  for (const [session, orderNumber] of [
    [other, placed.orderNumber],
    [token, anonymous.orderNumber],
  ] as const)
    await assert.rejects(
      service.orderAgain(session, undefined, randomUUID(), { orderNumber }),
      /not found/i,
    );
  await db.customerSession.updateMany({
    where: { customerId: profile.id },
    data: { expiresAt: new Date(0) },
  });
  await assert.rejects(service.buyerOrders(token, {}), /Unauthorized/);
  await assert.rejects(place(), /Unauthorized/);
  await assert.rejects(
    service.orderAgain(token, undefined, randomUUID(), {
      orderNumber: placed.orderNumber,
    }),
    /Unauthorized/,
  );
});

test("order again checks current options and available stock atomically, preserves other lines and never doubles quantities", async () => {
  const a = await variant("70.00", 10),
    b = await variant("35.00", 5),
    keep = await variant("10.00", 7);
  const list = await db.priceList.create({
    data: { name: `Repeat ${randomUUID()}` },
  });
  const tier = await db.tradePriceList.create({
    data: { branchId, priceListId: list.id, minimumUnits: 1 },
  });
  const token = await buyer("PENDING", tier.id);
  const cart = await bag([
    [a.id, 3],
    [b.id, 2],
  ]);
  const review = await service.cart(cart.id, cart.cartToken);
  const { orderNumber } = await service.checkoutAccount(
    cart.cartToken,
    token,
    cart.id,
    {
      cartId: cart.id,
      accountKey: (await service.account(token)).accountKey,
      reviewKey: review.review.PICKUP.key,
      fulfilment: { method: "PICKUP" },
      paymentMethod: "TEST",
    },
  );
  const active = await bag([
    [a.id, 4],
    [keep.id, 1],
  ]);
  const again = (key: string) =>
    service.orderAgain(token, active.cartToken, key, {
      orderNumber,
      cartId: active.id,
    });
  await assert.rejects(
    service.orderAgain(token, cart.cartToken, randomUUID(), {
      orderNumber,
      cartId: cart.id,
    }),
    /checked out/,
  );
  await assert.rejects(
    service.orderAgain(token, cart.cartToken, randomUUID(), {
      orderNumber,
      cartId: active.id,
    }),
    /not found/i,
  );
  await db.productVariant.update({
    where: { id: a.id },
    data: { price: "71.25", attributes: { Length: "20 inch" } },
  });
  await assert.rejects(again(randomUUID()), /option/i);
  await db.productVariant.update({
    where: { id: a.id },
    data: { attributes: {} },
  });
  await move(b.id, 2, "ADJUSTMENT", locationId, "UNAVAILABLE");
  await move(b.id, -2);
  // Five on hand, two held and two unavailable: only one can be sold.
  await assert.rejects(again(randomUUID()), /stock/i);
  assert.equal(
    (await service.cart(active.id, active.cartToken)).subtotal,
    "295.00",
  );
  await move(b.id, 1);
  const full = await bag([[(await variant("999999999999.99", 1)).id, 1]]);
  const before = await service.cart(full.id, full.cartToken);
  await assert.rejects(
    service.orderAgain(token, full.cartToken, randomUUID(), {
      orderNumber,
      cartId: full.id,
    }),
    /Amount outside allowed range/,
  );
  assert.deepEqual(await service.cart(full.id, full.cartToken), before);
  const key = randomUUID();
  await Promise.all([again(key), again(key), again(randomUUID())]);
  const current = await service.cart(active.id, active.cartToken);
  assert.deepEqual(
    new Map(current.items.map((i) => [i.variantId, i.quantity])),
    new Map([
      [a.id, 4],
      [b.id, 2],
      [keep.id, 1],
    ]),
  );
  assert.equal(current.subtotal, "365.00");
  const freshKey = randomUUID();
  const fresh = () =>
    service.orderAgain(token, undefined, freshKey, { orderNumber });
  const [one, two] = await Promise.all([fresh(), fresh()]);
  assert.deepEqual(one, two);
  assert.equal((await service.cart(one.id, one.cartToken)).subtotal, "283.75");
  assert.equal(
    (await service.buyerOrders(token, {})).items[0]?.total,
    "280.00",
  );
  assert.equal(
    await db.stockReservation.count({
      where: { variantId: { in: [a.id, b.id] } },
    }),
    2,
  );
});

async function product(name: string) {
  const { categoryId } = await db.product.findUniqueOrThrow({
    where: { id: productId },
    select: { categoryId: true },
  });
  return (
    await db.product.create({
      data: {
        categoryId,
        name,
        slug: `bag-${randomUUID()}`,
        description: "Disposable test product",
        published: true,
      },
    })
  ).id;
}
async function option(
  owner: string,
  price: string,
  units: number,
  attributes: Record<string, string> = {},
) {
  const v = await db.productVariant.create({
    data: { productId: owner, sku: `BAG-${randomUUID()}`, price, attributes },
  });
  if (units) await move(v.id, units, "OPENING");
  return v;
}
const quantities = (cart: {
  items: { variantId: string; quantity: number }[];
}) => new Map(cart.items.map((i) => [i.variantId, i.quantity]));

test("adding to the cart increments one line under the cart lock, so concurrent adds all count; limits, bad input and a submitted cart change nothing", async () => {
  const v = await variant("40.00", 5);
  const cart = await service.createCart({});
  const add = async (quantity: number, variantId = v.id, into = cart) =>
    service.addItem(into.id, into.cartToken, { variantId, quantity });
  await Promise.all(Array.from({ length: 6 }, () => add(2)));
  const counted = await service.cart(cart.id, cart.cartToken);
  assert.deepEqual(quantities(counted), new Map([[v.id, 12]]));
  assert.equal(counted.subtotal, "480.00");
  // Adding never reserves; the cart reports the shortfall and checkout still refuses to oversell.
  assert.deepEqual(counted.stock, [{ variantId: v.id, available: 5 }]);
  await assert.rejects(
    service.checkout(
      cart.cartToken,
      randomUUID(),
      guestBody(cart.id, counted.review.PICKUP.key),
    ),
    /Insufficient stock/,
  );
  await assert.rejects(add(989), /quantity limit/);
  for (const quantity of [0, 1001, 1.5])
    await assert.rejects(add(quantity), /Invalid commerce request/);
  await assert.rejects(
    async () =>
      service.addItem(cart.id, cart.cartToken, {
        variantId: v.id,
        quantity: 1,
        price: "1.00",
      }),
    /Invalid commerce request/,
  );
  await assert.rejects(
    service.addItem(cart.id, randomBytes(32).toString("base64url"), {
      variantId: v.id,
      quantity: 1,
    }),
    /not found/i,
  );
  await assert.rejects(add(1, randomUUID()), /no longer available/);
  assert.deepEqual(
    await service.cart(cart.id, cart.cartToken),
    counted,
    "a refused addition leaves the cart exactly as it was",
  );

  const spares = await Promise.all(
    Array.from({ length: 50 }, () =>
      db.productVariant.create({
        data: { productId, sku: `BAG-${randomUUID()}`, price: "1.00" },
      }),
    ),
  );
  const full = await service.createCart({});
  await db.cartItem.createMany({
    data: spares.map((s) => ({
      cartId: full.id,
      variantId: s.id,
      quantity: 1,
    })),
  });
  await assert.rejects(add(1, v.id, full), /line limit/);
  // The header count matches the cart view, withdrawn lines included, without pricing anything.
  await db.productVariant.update({
    where: { id: spares[1]!.id },
    data: { active: false },
  });
  const listed = await service.cart(full.id, full.cartToken);
  assert.equal(listed.unavailableItems.length, 1);
  assert.deepEqual(await service.cartUnits(full.id, full.cartToken), {
    units: [...listed.items, ...listed.unavailableItems].reduce(
      (n, i) => n + i.quantity,
      0,
    ),
    submitted: false,
  });
  assert.deepEqual(await service.cartUnits(cart.id, cart.cartToken), {
    units: 12,
    submitted: false,
  });
  await assert.rejects(
    service.cartUnits(cart.id, randomBytes(32).toString("base64url")),
    /not found/i,
  );
  await add(1, spares[0]!.id, full);
  assert.equal(
    (
      await db.cartItem.findUniqueOrThrow({
        where: {
          cartId_variantId: { cartId: full.id, variantId: spares[0]!.id },
        },
      })
    ).quantity,
    2,
  );

  const holder = await bag([[v.id, 1]]);
  await service.checkout(
    holder.cartToken,
    randomUUID(),
    guestBody(
      holder.id,
      (await service.cart(holder.id, holder.cartToken)).review.PICKUP.key,
    ),
  );
  await assert.rejects(add(1, v.id, holder), /checked out/);
  assert.deepEqual(await service.cartUnits(holder.id, holder.cartToken), {
    units: 1,
    submitted: true,
  });
  await assert.rejects(
    service.changeOption(holder.id, holder.cartToken, {
      variantId: v.id,
      quantity: 1,
      toVariantId: spares[0]!.id,
    }),
    /checked out/,
  );
  assert.deepEqual(
    quantities(await service.cart(holder.id, holder.cartToken)),
    new Map([[v.id, 1]]),
  );
});

test("changing a cart option moves the quantity the shopper saw to another sellable option of the same item, merges an existing line and never overwrites another window's edit", async () => {
  const item = await product("Synthetic length choice");
  const short = await option(item, "110.00", 12, { Length: "14 inch" }),
    long = await option(item, "130.00", 12, { Length: "18 inch" }),
    soldOut = await option(item, "150.00", 0, { Length: "22 inch" }),
    retired = await option(item, "175.00", 4, { Length: "26 inch" }),
    few = await option(item, "140.00", 2, { Length: "20 inch" }),
    mid = await option(item, "120.00", 12, { Length: "16 inch" });
  await db.productVariant.update({
    where: { id: retired.id },
    data: { active: false },
  });
  const elsewhere = await variant("40.00", 5);
  const cart = await bag([
    [short.id, 3],
    [long.id, 2],
  ]);
  const change = async (
    variantId: string,
    quantity: number,
    toVariantId: string,
  ) =>
    service.changeOption(cart.id, cart.cartToken, {
      variantId,
      quantity,
      toVariantId,
    });
  const reviewed = await service.cart(cart.id, cart.cartToken);
  await assert.rejects(change(short.id, 2, long.id), /cart line changed/);
  await assert.rejects(change(elsewhere.id, 1, short.id), /cart line changed/);
  for (const other of [elsewhere.id, retired.id, randomUUID()])
    await assert.rejects(change(short.id, 3, other), /not available/);
  // A switch never creates a line the pilot location can't supply: sold out, or fewer than the line holds.
  for (const other of [soldOut.id, few.id])
    await assert.rejects(change(short.id, 3, other), /Not enough stock/);
  await assert.rejects(
    async () =>
      service.changeOption(cart.id, cart.cartToken, {
        variantId: short.id,
        quantity: 3,
      }),
    /Invalid commerce request/,
  );
  await assert.rejects(
    service.changeOption(cart.id, randomBytes(32).toString("base64url"), {
      variantId: short.id,
      quantity: 3,
      toVariantId: long.id,
    }),
    /not found/i,
  );
  assert.deepEqual(await service.cart(cart.id, cart.cartToken), reviewed);

  const merged = await change(short.id, 3, long.id);
  assert.deepEqual(quantities(merged), new Map([[long.id, 5]]));
  assert.equal(merged.subtotal, "650.00");
  // A checkout reviewed before the switch is refused rather than placed at the old lines.
  await assert.rejects(
    service.checkout(
      cart.cartToken,
      randomUUID(),
      guestBody(cart.id, reviewed.review.PICKUP.key),
    ),
    /review/i,
  );
  assert.deepEqual(await change(long.id, 5, long.id), merged);

  // Two windows switching the same line: exactly one applies and the units are never duplicated.
  const raced = await Promise.allSettled([
    change(long.id, 5, short.id),
    change(long.id, 5, mid.id),
  ]);
  assert.equal(raced.filter((r) => r.status === "fulfilled").length, 1);
  assert.match(
    String(
      raced.find((r): r is PromiseRejectedResult => r.status === "rejected")
        ?.reason,
    ),
    /cart line changed/,
  );
  const settled = await service.cart(cart.id, cart.cartToken);
  assert.equal(settled.items.length, 1);
  assert.equal(settled.items[0]?.quantity, 5);
  assert.ok([short.id, mid.id].includes(settled.items[0]!.variantId));

  await service.setItem(cart.id, cart.cartToken, {
    variantId: settled.items[0]!.variantId,
    quantity: 0,
  });
  await service.setItem(cart.id, cart.cartToken, {
    variantId: short.id,
    quantity: 600,
  });
  await service.setItem(cart.id, cart.cartToken, {
    variantId: long.id,
    quantity: 500,
  });
  const large = await service.cart(cart.id, cart.cartToken);
  await assert.rejects(change(short.id, 600, long.id), /quantity limit/);
  assert.deepEqual(await service.cart(cart.id, cart.cartToken), large);
});

test("the retail cart offers each multi-option line's sellable options with pilot-location stock; single-option lines and trade views offer none", async () => {
  const item = await product("Synthetic option list");
  const a = await option(item, "110.00", 12, { Length: "14 inch" }),
    b = await option(item, "130.00", 0, { Length: "18 inch" }),
    off = await option(item, "90.00", 3, { Length: "10 inch" });
  await db.productVariant.update({
    where: { id: off.id },
    data: { active: false },
  });
  await move(b.id, 7, "OPENING", otherLocationId);
  const only = await option(
    await product("Synthetic single option"),
    "50.00",
    2,
  );
  const cart = await bag([
    [a.id, 1],
    [only.id, 1],
  ]);
  const view = await service.cart(cart.id, cart.cartToken);
  assert.deepEqual(view.choices, [
    {
      variantId: a.id,
      options: [
        { v: a, length: "14 inch", price: "110.00", available: 12 },
        { v: b, length: "18 inch", price: "130.00", available: 0 },
      ]
        .sort((x, y) => (x.v.sku < y.v.sku ? -1 : 1))
        .map(({ v, length, price, available }) => ({
          id: v.id,
          sku: v.sku,
          attributes: { Length: length },
          price,
          currency: "KES",
          available,
        })),
    },
  ]);
  const list = await db.priceList.create({
    data: { name: `Choices ${randomUUID()}` },
  });
  const tier = await db.tradePriceList.create({
    data: { branchId, priceListId: list.id, minimumUnits: 1 },
  });
  const trade = await service.tradeCart(
    cart.id,
    cart.cartToken,
    await buyer("APPROVED", tier.id),
  );
  assert.equal("choices" in trade, false);
});

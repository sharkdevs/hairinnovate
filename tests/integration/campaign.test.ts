import { strict as assert } from "node:assert";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { PrismaClient } from "@prisma/client";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { postMovement } from "../../apps/api/src/inventory/ledger";
import { CommerceService } from "../../apps/api/src/commerce/commerce.service";

const db = new PrismaClient();
const service = new CommerceService(db);
let branchId: string, staffId: string, variantId: string;
const priorEnv = Object.fromEntries(
  [
    "NODE_ENV",
    "PILOT_LOCATION_CODE",
    "COMMERCE_TEST_CALLBACK_SECRET",
    "COMMERCE_TEST_DELIVERY_FEE_KES",
  ].map((key) => [key, process.env[key]]),
);
const staff = () => ({ id: staffId, branchId, permissions: ["orders.read"] });
const context = {
  source: "synthetic-newsletter",
  medium: "email",
  campaign: "synthetic-spring",
  content: "hero-link",
  term: "wave wig",
  landingPage: "product",
  referralDomain: "news.synthetic-referrer.example",
};

before(async () => {
  assertTestEnvironment(process.env);
  process.env.NODE_ENV = "test";
  process.env.COMMERCE_TEST_CALLBACK_SECRET = randomBytes(32).toString("hex");
  delete process.env.COMMERCE_TEST_DELIVERY_FEE_KES;
  const suffix = randomUUID();
  const org = await db.organisation.create({
    data: { name: "Synthetic campaign organisation", code: `CC-${suffix}` },
  });
  branchId = (
    await db.branch.create({
      data: {
        organisationId: org.id,
        name: "Synthetic campaign pilot",
        code: `CC-${suffix}`,
      },
    })
  ).id;
  const pilot = await db.location.create({
    data: { branchId, name: "Synthetic campaign shop", code: `CC-${suffix}` },
  });
  process.env.PILOT_LOCATION_CODE = pilot.code;
  staffId = (
    await db.user.create({
      data: {
        branchId,
        name: "Synthetic campaign reviewer",
        email: `campaign-${suffix}@example.invalid`,
        passwordHash: "no-login",
      },
    })
  ).id;
  const category = await db.category.create({
    data: { name: "Synthetic campaign", slug: `campaign-${suffix}` },
  });
  const product = await db.product.create({
    data: {
      categoryId: category.id,
      name: "Synthetic campaign item",
      slug: `campaign-${suffix}`,
      description: "Disposable test product",
      published: true,
    },
  });
  variantId = (
    await db.productVariant.create({
      data: { productId: product.id, sku: `CC-${suffix}`, price: "25.00" },
    })
  ).id;
  await db.$transaction((tx) =>
    postMovement(tx, {
      variantId,
      locationId: pilot.id,
      quantityDelta: 20,
      type: "OPENING",
      reason: "Synthetic campaign opening stock",
      referenceId: randomUUID(),
    }),
  );
});
after(async () => {
  await db.$disconnect();
  for (const [k, v] of Object.entries(priorEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

async function reviewedBag() {
  const cart = await service.createCart({});
  await service.setItem(cart.id, cart.cartToken, { variantId, quantity: 1 });
  const review = (await service.cart(cart.id, cart.cartToken)).review;
  return {
    cart,
    body: (attribution?: Record<string, string>) => ({
      cartId: cart.id,
      reviewKey: review.PICKUP.key,
      customer: { name: "Synthetic campaign guest", phone: "+254711000001" },
      fulfilment: { method: "PICKUP" },
      paymentMethod: "TEST",
      ...(attribution && { attribution }),
    }),
  };
}

test("a tagged landing context reaches staff order detail once, survives an identical retry and stays out of the guest lookup", async () => {
  const { cart, body } = await reviewedBag();
  const key = randomUUID();
  const placed = await service.checkout(cart.cartToken, key, body(context));
  const replay = await service.checkout(cart.cartToken, key, body(context));
  assert.equal(replay.orderNumber, placed.orderNumber);
  assert.equal(await db.order.count({ where: { cartId: cart.id } }), 1);
  await assert.rejects(
    service.checkout(
      cart.cartToken,
      key,
      body({ ...context, content: "other-link" }),
    ),
    /idempotency/i,
  );
  const order = await db.order.findUniqueOrThrow({
    where: { orderNumber: placed.orderNumber },
  });
  assert.deepEqual(
    {
      content: order.campaignContent,
      term: order.campaignTerm,
      landingPage: order.landingPage,
      referralDomain: order.referralDomain,
    },
    {
      content: "hero-link",
      term: "wave wig",
      landingPage: "product",
      referralDomain: "news.synthetic-referrer.example",
    },
  );
  assert.deepEqual(
    (await service.detail(staff(), order.id)).attribution,
    context,
  );
  const guest = JSON.stringify(
    await service.lookup(placed.orderNumber, placed.lookupToken),
  );
  for (const value of [
    "attribution",
    "landingPage",
    "referralDomain",
    context.source,
    context.campaign,
    context.content,
    context.term,
    context.referralDomain,
  ])
    assert.ok(!guest.includes(value), `guest lookup exposed ${value}`);
});

test("an untagged order keeps the original staff attribution shape and records no landing context", async () => {
  const { cart, body } = await reviewedBag();
  const placed = await service.checkout(cart.cartToken, randomUUID(), body());
  const order = await db.order.findUniqueOrThrow({
    where: { orderNumber: placed.orderNumber },
  });
  assert.deepEqual((await service.detail(staff(), order.id)).attribution, {
    source: null,
    medium: null,
    campaign: null,
  });
  assert.deepEqual(
    [
      order.campaignContent,
      order.campaignTerm,
      order.landingPage,
      order.referralDomain,
    ],
    [null, null, null, null],
  );
});

test("invalid campaign context is rejected before an order or stock hold exists, and the database refuses raw paths and URLs", async () => {
  const { cart, body } = await reviewedBag();
  const holds = await db.stockReservation.count({ where: { variantId } });
  for (const attribution of [
    { ...context, landingPage: "/shop/synthetic?utm_source=x" },
    { ...context, landingPage: "cart" },
    { ...context, referralDomain: "https://news.synthetic-referrer.example/a" },
    { ...context, referralDomain: "127.0.0.1" },
    { ...context, referralDomain: "localhost" },
    { ...context, term: "0712 345 678" },
    { ...context, content: "a".repeat(81) },
    { ...context, landingUrl: "https://synthetic.example/" },
  ])
    await assert.rejects(
      async () =>
        service.checkout(cart.cartToken, randomUUID(), body(attribution)),
      /Invalid commerce request/,
    );
  assert.equal(await db.order.count({ where: { cartId: cart.id } }), 0);
  assert.equal(
    await db.stockReservation.count({ where: { variantId } }),
    holds,
  );
  const placed = await service.checkout(cart.cartToken, randomUUID(), body());
  for (const data of [
    { landingPage: "/shop/synthetic" },
    { referralDomain: "https://synthetic.example/path?code=1" },
    { referralDomain: "Synthetic.Example" },
  ])
    await assert.rejects(
      db.order.update({ where: { orderNumber: placed.orderNumber }, data }),
      /campaign_landing_page|campaign_referral_domain|check constraint/i,
    );
});

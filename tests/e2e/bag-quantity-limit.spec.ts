import { expect, test, type Locator, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomInt, randomUUID } from "node:crypto";
import { hashPassword } from "../../apps/api/src/auth/password";
import { postMovement } from "../../apps/api/src/inventory/ledger";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { interruptCheckout } from "./checkout-interruption";

const shop = process.env.STOREFRONT_URL ?? "http://127.0.0.1:3100";

async function withDb<T>(work: (db: PrismaClient) => Promise<T>) {
  assertTestEnvironment(process.env);
  const db = new PrismaClient();
  try {
    return await work(db);
  } finally {
    await db.$disconnect();
  }
}

// Two disposable published single-option products with more than 1,000 sellable units each
// at the active pilot location. Seeded merchandise is never touched.
const bulkStock = () =>
  withDb((db) =>
    db.$transaction(
      async (tx) => {
        const key = randomUUID().slice(0, 8);
        const { id: categoryId } = await tx.category.findUniqueOrThrow({
          where: { slug: "wigs" },
        });
        const location = await tx.location.findUniqueOrThrow({
          where: { code: process.env.PILOT_LOCATION_CODE || "NBO-SHOP" },
          select: { id: true, branchId: true },
        });
        const lines = [];
        for (const part of ["A", "B"]) {
          const sku = `SYN-BLK-${part}-${key}`;
          const product = await tx.product.create({
            data: {
              categoryId,
              slug: `sample-bulk-${part.toLowerCase()}-${key}`,
              name: `Synthetic bulk study ${part} ${key}`,
              description: "Isolated browser fixture.",
              published: true,
              media: {
                create: [
                  {
                    url: "/illustrations/wave.svg",
                    alt: "Wave sample",
                    position: 0,
                  },
                ],
              },
              variants: {
                create: [
                  {
                    sku,
                    attributes: { Texture: "Wave", Length: "14 in" },
                    price: "30.00",
                  },
                ],
              },
            },
            select: {
              id: true,
              slug: true,
              variants: { select: { id: true } },
            },
          });
          const variantId = product.variants[0]!.id;
          await postMovement(tx, {
            locationId: location.id,
            variantId,
            quantityDelta: 1200,
            type: "OPENING",
            referenceId: variantId,
            reason: "Synthetic bulk-stock fixture",
          });
          lines.push({
            productId: product.id,
            slug: product.slug,
            sku,
            variantId,
          });
        }
        return { branchId: location.branchId, lines: lines as [Line, Line] };
      },
      { timeout: 30000 },
    ),
  );
type Line = { productId: string; slug: string; sku: string; variantId: string };
type Fixture = Awaited<ReturnType<typeof bulkStock>>;
const retire = (f: Fixture) =>
  withDb((db) =>
    db.product.updateMany({
      where: { id: { in: f.lines.map((l) => l.productId) } },
      data: { published: false, archived: true },
    }),
  );
const storedQuantities = (f: Fixture) =>
  withDb((db) =>
    db.cartItem.findMany({
      where: { variantId: { in: f.lines.map((l) => l.variantId) } },
      select: { variantId: true, quantity: true },
      orderBy: { quantity: "asc" },
    }),
  );

// Synthetic approved buyer whose terms are fixed here and never edited by the test:
// the first line's minimum is exactly the 1,000 bag limit, the second is above it.
async function approvedBuyer(f: Fixture) {
  const phone = `+2547${randomInt(10000000, 99999999)}`,
    password = randomUUID();
  const listId = await withDb(async (db) => {
    const { id: approverId } = await db.user.findFirstOrThrow({
      where: { email: "manager@example.test", branchId: f.branchId },
      select: { id: true },
    });
    const list = await db.priceList.create({
      data: {
        name: `Synthetic bulk terms ${randomUUID()}`,
        items: {
          create: [
            {
              variantId: f.lines[0].variantId,
              price: "20.00",
              minimumQuantity: 1000,
            },
            {
              variantId: f.lines[1].variantId,
              price: "20.00",
              minimumQuantity: 1500,
            },
          ],
        },
      },
    });
    const tier = await db.tradePriceList.create({
      data: { branchId: f.branchId, priceListId: list.id, minimumUnits: 1 },
    });
    const customer = await db.customer.create({
      data: {
        name: `Synthetic bulk buyer ${randomUUID().slice(0, 8)}`,
        phone,
        passwordHash: await hashPassword(password),
        branches: { create: { branchId: f.branchId } },
      },
    });
    await db.tradeAccount.create({
      data: {
        customerId: customer.id,
        priceListId: tier.id,
        businessName: "Synthetic bulk trade",
        status: "APPROVED",
        approverId,
        approvedAt: new Date(),
      },
    });
    return list.id;
  });
  return { phone, password, listId };
}

async function addToBag(page: Page, line: Line, quantity: number) {
  await page.goto(`${shop}/shop/${line.slug}`);
  await page.getByLabel("Quantity to add").fill(String(quantity));
  await page.getByRole("button", { name: "Add to cart", exact: true }).click();
  // A refused addition stays on the product page with its reason; an accepted one is opened from View cart.
  const added = page.getByRole("link", { name: "View cart" });
  const refused = page.getByRole("main").getByRole("alert");
  await expect(added.or(refused).first()).toBeVisible();
  if (await added.isVisible()) {
    await added.click();
    await expect(
      page.getByRole("heading", { name: "Your cart" }),
    ).toBeVisible();
  }
}

async function signInBuyer(page: Page, f: Fixture) {
  const buyer = await approvedBuyer(f);
  await page.goto(`${shop}/account`);
  await page.getByLabel("Phone number").fill(buyer.phone);
  await page.getByLabel("Password", { exact: true }).fill(buyer.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("heading", { name: "Your account" }),
  ).toBeVisible();
  return buyer;
}

async function expectBlankTracking(page: Page, reference: string) {
  await expect(page.getByLabel("Order reference")).toHaveValue("");
  await expect(page.getByLabel("Private access code")).toHaveValue("");
  await expect(page.getByRole("main")).not.toContainText(reference);
  await expect(
    page.getByRole("button", { name: "Initiate test payment" }),
  ).toHaveCount(0);
}

// The typed value proves nothing: wait for the bag update, then its stored quantity and recalculated line total.
async function setQuantity(
  page: Page,
  f: Fixture,
  line: Line,
  quantity: number,
) {
  const field = page.getByLabel(`Quantity for ${line.sku}`);
  const article = page.locator("article").filter({ has: field });
  await field.fill(String(quantity));
  const saved = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" && new URL(r.url()).pathname === "/cart",
  );
  await article.getByRole("button", { name: "Update quantity" }).click();
  expect((await saved).status()).toBeLessThan(400);
  await expect
    .poll(async () =>
      (await storedQuantities(f))
        .filter((i) => i.variantId === line.variantId)
        .map((i) => i.quantity),
    )
    .toEqual([quantity]);
  await expect(article).toContainText(
    `Line total: KSh ${(quantity * 30).toLocaleString("en-US")}.00`,
  );
  await expect(field).toHaveValue(String(quantity));
}

test("a bag line accepts 1,000 units, and an accumulated add above it is explained without changing the stored quantity", async ({
  page,
}) => {
  test.setTimeout(180000);
  const f = await bulkStock();
  const [line] = f.lines;
  try {
    await addToBag(page, line, 1000);
    await expect(
      page.getByRole("heading", { name: "Your cart" }),
    ).toBeVisible();
    const field = page.getByLabel(`Quantity for ${line.sku}`);
    await expect(field).toHaveValue("1000");
    await expect(field).toHaveAttribute("max", "1000");
    await expect(field).not.toHaveAttribute("aria-invalid");
    await expect(
      page.getByRole("link", { name: "Continue to checkout" }),
    ).toBeVisible();

    const overflows = (value: string) =>
      field.evaluate((el, v) => {
        const input = el as HTMLInputElement;
        input.value = v;
        return input.validity.rangeOverflow;
      }, value);
    expect(await overflows("1001")).toBe(true);
    expect(await overflows("1000")).toBe(false);
    await setQuantity(page, f, line, 400);
    await setQuantity(page, f, line, 1000);

    await addToBag(page, line, 1);
    const full = page.getByRole("main").getByRole("alert");
    await expect(full).toContainText(
      "Your cart already has 1,000 of this option, the most one order can hold.",
    );
    expect(await storedQuantities(f)).toEqual([
      { variantId: line.variantId, quantity: 1000 },
    ]);

    await page.goto(`${shop}/cart`);
    await setQuantity(page, f, line, 400);
    await addToBag(page, line, 601);
    await expect(page.getByRole("main").getByRole("alert")).toContainText(
      "Your cart already has 400 of this option. One order can hold up to 1,000 of an option, so add 600 or fewer.",
    );
    expect(await storedQuantities(f)).toEqual([
      { variantId: line.variantId, quantity: 400 },
    ]);
    await addToBag(page, line, 600);
    await expect(page.getByLabel(`Quantity for ${line.sku}`)).toHaveValue(
      "1000",
    );
    expect(await storedQuantities(f)).toEqual([
      { variantId: line.variantId, quantity: 1000 },
    ]);
  } finally {
    await retire(f);
  }
});

test("an approved trade minimum of 1,000 offers its correction, and one above the limit offers only removal or contact", async ({
  page,
}) => {
  test.setTimeout(180000);
  const f = await bulkStock();
  const [atLimit, aboveLimit] = f.lines;
  try {
    const buyer = await signInBuyer(page, f);
    await addToBag(page, atLimit, 1);
    await expect(page.getByLabel(`Quantity for ${atLimit.sku}`)).toHaveValue(
      "1",
    );
    await addToBag(page, aboveLimit, 1);
    await expect(page.getByLabel(`Quantity for ${aboveLimit.sku}`)).toHaveValue(
      "1",
    );
    await page
      .getByRole("link", { name: "Review approved trade pricing" })
      .click();
    await expect(
      page.getByRole("heading", { name: "Trade quote not available" }),
    ).toBeVisible();

    const main = page.getByRole("main");
    await expect(
      main.getByText(
        `Your approved trade minimum for ${atLimit.sku} is 1,000 units; your cart has 1.`,
      ),
    ).toBeVisible();
    await expect(
      main.getByText(
        new RegExp(
          `minimum for ${aboveLimit.sku} is 1,500 units; your cart has 1\\. This online checkout can place up to 1,000 of one option, so it can.t meet this minimum\\.`,
        ),
      ),
    ).toBeVisible();
    await expect(
      page.getByRole("button", {
        name: `Change to 1500 for ${aboveLimit.sku}`,
      }),
    ).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Change to/ })).toHaveCount(
      1,
    );
    await expect(
      page.getByRole("link", {
        name: `Contact the team about ${aboveLimit.sku}`,
      }),
    ).toHaveAttribute("href", "/contact");

    await page
      .getByRole("button", { name: `Change to 1000 for ${atLimit.sku}` })
      .click();
    await expect(
      main.getByText(`Your approved trade minimum for ${atLimit.sku}`),
    ).toHaveCount(0);
    await expect(
      main.getByText(new RegExp(`minimum for ${aboveLimit.sku}`)),
    ).toBeVisible();
    expect(await storedQuantities(f)).toEqual([
      { variantId: aboveLimit.variantId, quantity: 1 },
      { variantId: atLimit.variantId, quantity: 1000 },
    ]);

    await page
      .getByRole("button", { name: `Remove ${aboveLimit.sku}`, exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Trade quote", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Place test trade order" }),
    ).toBeVisible();
    expect(await storedQuantities(f)).toEqual([
      { variantId: atLimit.variantId, quantity: 1000 },
    ]);
    expect(
      await withDb((db) =>
        db.priceListItem.findMany({
          where: { priceListId: buyer.listId },
          select: { variantId: true, price: true, minimumQuantity: true },
          orderBy: { minimumQuantity: "asc" },
        }),
      ).then((items) =>
        items.map((i) => [i.variantId, i.price.toFixed(2), i.minimumQuantity]),
      ),
    ).toEqual([
      [atLimit.variantId, "20.00", 1000],
      [aboveLimit.variantId, "20.00", 1500],
    ]);
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Place test trade order" }).click();
    const reference = await page
      .getByRole("heading", { name: /^HI-/ })
      .innerText();
    const initiate = page.getByRole("button", {
      name: "Initiate test payment",
    });
    await expect(initiate).toBeVisible();
    const expired = await withDb((db) =>
      db.customerSession.updateMany({
        where: { customer: { phone: buyer.phone } },
        data: { expiresAt: new Date(0) },
      }),
    );
    expect(expired.count).toBe(1);
    await initiate.click();
    await expect(main.getByRole("alert")).toContainText(
      /no test payment was started/i,
    );
    await page.reload();
    await expectBlankTracking(page, reference);
    expect(
      await withDb((db) =>
        db.payment.count({ where: { order: { orderNumber: reference } } }),
      ),
    ).toBe(0);
  } finally {
    await retire(f);
  }
});

test("name corrections leave marketing alone and each explicit choice survives a refresh without triggering a send", async ({
  page,
}) => {
  const f = await bulkStock();
  const stale = await page.context().newPage();
  try {
    const buyer = await signInBuyer(page, f);
    await page
      .getByRole("link", { name: "Details and marketing preferences" })
      .click();
    const choices = (tab: Page) =>
      tab.getByRole("group", { name: "SMS marketing" });
    await expect(page.getByText(buyer.phone, { exact: true })).toBeVisible();
    await expect(page.getByRole("radio", { checked: true })).toHaveCount(0);
    await expect(choices(page)).toContainText("No choice recorded");
    await page.getByLabel("Full name").fill("Synthetic renamed buyer");
    await page.getByRole("button", { name: "Save name" }).click();
    await expect(page.getByRole("status")).toContainText("Name saved");
    await page.reload();
    await expect(page.getByLabel("Full name")).toHaveValue(
      "Synthetic renamed buyer",
    );
    await expect(choices(page)).toContainText("No choice recorded");
    await stale.goto(`${shop}/account/details`);
    await choices(page).getByLabel("Allow SMS marketing").check();
    await choices(page)
      .getByRole("button", { name: "Save SMS choice" })
      .click();
    await expect(choices(page)).toContainText("Current choice: Allowed");
    await choices(page).getByLabel("Decline SMS marketing").check();
    await choices(page)
      .getByRole("button", { name: "Save SMS choice" })
      .click();
    await expect(choices(page)).toContainText("Current choice: Declined");
    await choices(stale).getByLabel("Allow SMS marketing").check();
    await choices(stale)
      .getByRole("button", { name: "Save SMS choice" })
      .click();
    await expect(stale.getByRole("main").getByRole("alert")).toContainText(
      /changed/i,
    );
    await page.reload();
    await expect(choices(page)).toContainText("Current choice: Declined");
    await expect(page.getByRole("radio", { checked: true })).toHaveCount(0);
    const saved = await withDb((db) =>
      db.customer.findUniqueOrThrow({
        where: { phone: buyer.phone },
        select: {
          id: true,
          notifications: { select: { id: true } },
          consents: {
            orderBy: { sequence: "asc" },
            select: {
              buyerActorId: true,
              actorId: true,
              channel: true,
              granted: true,
              purpose: true,
            },
          },
        },
      }),
    );
    expect(saved.notifications).toEqual([]);
    expect(saved.consents).toEqual(
      [true, false].map((granted) => ({
        buyerActorId: saved.id,
        actorId: null,
        channel: "SMS",
        granted,
        purpose: "MARKETING",
      })),
    );
    await addToBag(page, f.lines[0], 1);
    await page.getByRole("link", { name: "Continue to checkout" }).click();
    await expect(
      page.getByText("Synthetic renamed buyer", { exact: true }),
    ).toBeVisible();
  } finally {
    await stale.close();
    await retire(f);
  }
});

test("signed-in retail checkout recovers a lost reply and rebuilds the selection at current prices only for that buyer", async ({
  page,
}) => {
  test.setTimeout(150000);
  const f = await bulkStock();
  const [line] = f.lines;
  const other = await page.context().newPage();
  const tracking = await page.context().newPage();
  try {
    const buyer = await signInBuyer(page, f);
    await addToBag(page, line, 2);
    await page.getByRole("link", { name: "Continue to checkout" }).click();
    await expect(page.getByText(buyer.phone, { exact: true })).toBeVisible();
    await expect(page.getByLabel("Phone number")).toHaveCount(0);
    const { cartId } = await withDb((db) =>
      db.cartItem.findFirstOrThrow({
        where: { variantId: line.variantId },
        select: { cartId: true },
      }),
    );
    await page.getByRole("checkbox").check();
    await interruptCheckout(page, cartId, "Place test order");
    await page.goto(`${shop}/cart`);
    await page.getByRole("button", { name: "Check a signed-in order" }).click();
    await expect(page.getByLabel("Full name")).toHaveCount(0);
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Show my order" }).click();
    const number = await page
      .getByRole("heading", { name: /^HI-/ })
      .innerText();
    await tracking.goto(`${shop}/track`);
    await expect(tracking.getByRole("heading", { name: number })).toBeVisible();
    const initiate = tracking.getByRole("button", {
      name: "Initiate test payment",
    });
    await expect(initiate).toBeVisible();
    const orders = () =>
      withDb((db) =>
        db.order.findMany({
          where: { items: { some: { variantId: line.variantId } } },
          select: {
            orderNumber: true,
            channel: true,
            contactPhone: true,
            cartId: true,
            payments: { select: { id: true } },
            reservations: { select: { quantity: true } },
          },
        }),
      );
    expect(await orders()).toEqual([
      {
        orderNumber: number,
        channel: "ONLINE",
        contactPhone: buyer.phone,
        cartId,
        payments: [],
        reservations: [{ quantity: 2 }],
      },
    ]);
    await withDb((db) =>
      db.productVariant.update({
        where: { id: line.variantId },
        data: { price: "31.25" },
      }),
    );
    await page.goto(`${shop}/account`);
    await other.goto(`${shop}/account`);
    const history = page.getByRole("article").filter({ hasText: number });
    await expect(history).toContainText("KSh 60.00");
    await expect(history).toContainText(`Qty 2 · SKU: ${line.sku}`);
    await history.getByRole("button", { name: /Order again/ }).click();
    await expect(page.getByLabel(`Quantity for ${line.sku}`)).toHaveValue("2");
    await expect(
      page.getByRole("article").filter({ hasText: line.sku }),
    ).toContainText("Line total: KSh 62.50");
    await other.getByRole("button", { name: /Order again/ }).click();
    await expect(other.getByRole("main").getByRole("alert")).toContainText(
      /cart has changed/i,
    );
    await page.getByRole("link", { name: "Continue to checkout" }).click();
    await expect(page.getByText(buyer.phone, { exact: true })).toBeVisible();
    await other
      .getByRole("button", { name: "Sign out of customer account" })
      .click();
    await expect(
      other.getByRole("heading", { name: "Test account sign-in" }),
    ).toBeVisible();
    await other.goto(`${shop}/track`);
    await expectBlankTracking(other, number);
    await signInBuyer(other, f);
    await expect(other.getByRole("main")).not.toContainText(number);
    await other
      .getByRole("main")
      .getByRole("link", { name: "Track an order" })
      .click();
    await expectBlankTracking(other, number);
    await initiate.click();
    await expect(tracking.getByRole("main").getByRole("alert")).toContainText(
      /no test payment was started/i,
    );
    await tracking.reload();
    await expectBlankTracking(tracking, number);
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Place test order" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText(
      /sign-in has changed/i,
    );
    expect(await orders()).toMatchObject([
      { orderNumber: number, payments: [] },
    ]);
    expect(await storedQuantities(f)).toEqual(
      Array(2).fill({ variantId: line.variantId, quantity: 2 }),
    );
  } finally {
    await tracking.close();
    await other.close();
    await retire(f);
  }
});

async function checkoutDuringSave(page: Page, line: Locator) {
  const cart = `${shop}/cart`;
  const saving = page.getByText("Saving your change first…");
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(cart, async (route) => {
    if (route.request().method() === "POST") await held;
    await route.continue();
  });
  try {
    await Promise.all([
      page.waitForRequest((r) => r.url() === cart && r.method() === "POST"),
      line.getByRole("button", { name: "Update quantity" }).click(),
    ]);
    await page.getByRole("link", { name: "Continue to checkout" }).click();
    await expect(saving).toBeVisible();
    await expect(page).toHaveURL(cart);
  } finally {
    release();
    // A plain unroute lets Playwright continue the held POST itself, racing the handler's continue.
    await page.unrouteAll({ behavior: "wait" });
  }
  await expect(saving).toBeHidden();
}

test("old tabs cannot change a replacement bag or pay or close a different order", async ({
  page,
}) => {
  test.setTimeout(180000);
  const f = await bulkStock();
  const [first, second] = f.lines;
  const oldBag = await page.context().newPage();
  const oldTrade = await page.context().newPage();
  const current = await page.context().newPage();
  try {
    const buyer = await signInBuyer(page, f);
    const place = async (tab: Page) => {
      await expect(tab.getByLabel("Full name")).toHaveCount(0);
      await expect(tab.getByText(buyer.phone, { exact: true })).toBeVisible();
      await tab.getByRole("checkbox").check();
      await tab.getByRole("button", { name: "Place test order" }).click();
      return tab.getByRole("heading", { name: /^HI-/ }).innerText();
    };
    await addToBag(page, first, 1);
    await expect(page.getByLabel(`Quantity for ${first.sku}`)).toHaveValue("1");
    await addToBag(page, second, 1);
    await expect(page.getByLabel(`Quantity for ${second.sku}`)).toHaveValue(
      "1",
    );
    await oldBag.goto(`${shop}/cart`);
    await oldTrade.goto(`${shop}/checkout/trade`);
    const correct = oldTrade.getByRole("button", {
      name: `Change to 1000 for ${first.sku}`,
    });
    const remove = oldTrade.getByRole("button", {
      name: `Remove ${second.sku}`,
      exact: true,
    });
    await expect(correct).toBeVisible();
    await expect(remove).toBeVisible();

    await page
      .getByRole("button", { name: `Remove ${second.sku}`, exact: true })
      .click();
    await expect(page.getByLabel(`Quantity for ${second.sku}`)).toHaveCount(0);
    const remaining = page.getByRole("article").filter({ hasText: first.sku });
    await expect(remaining).toContainText("Line total: KSh 30.00");
    await expect(
      page
        .getByRole("complementary", { name: "Order summary" })
        .getByRole("definition"),
    ).toHaveText("KSh 30.00");
    expect(await storedQuantities(f)).toEqual([
      { variantId: first.variantId, quantity: 1 },
    ]);

    await remaining.getByRole("spinbutton").fill("4");
    await checkoutDuringSave(page, remaining);
    await expect(page).toHaveURL(`${shop}/checkout`);
    const review = page.getByRole("complementary", { name: "Your selection" });
    await expect(review.getByRole("listitem")).toContainText(
      `Qty 4 · SKU: ${first.sku}`,
    );
    await expect(review.getByRole("definition")).toHaveText([
      "KSh 120.00",
      "KSh 0.00",
      "KSh 120.00",
    ]);
    const orderA = await place(page);
    const saved = await withDb((db) =>
      db.order.findUniqueOrThrow({
        where: { orderNumber: orderA },
        select: {
          subtotal: true,
          total: true,
          items: { select: { variantId: true, quantity: true } },
        },
      }),
    );
    expect(saved.items).toEqual([{ variantId: first.variantId, quantity: 4 }]);
    expect([saved.subtotal.toFixed(2), saved.total.toFixed(2)]).toEqual([
      "120.00",
      "120.00",
    ]);
    await addToBag(current, first, 2);
    await expect(current.getByLabel(`Quantity for ${first.sku}`)).toHaveValue(
      "2",
    );
    await addToBag(current, second, 3);
    await expect(current.getByLabel(`Quantity for ${second.sku}`)).toHaveValue(
      "3",
    );
    const openLines = () =>
      withDb((db) =>
        db.cartItem.findMany({
          where: {
            variantId: { in: [first.variantId, second.variantId] },
            cart: { order: null },
          },
          select: { cartId: true, variantId: true, quantity: true },
          orderBy: { quantity: "asc" },
        }),
      );
    const original = await openLines();
    expect(original).toMatchObject([
      { variantId: first.variantId, quantity: 2 },
      { variantId: second.variantId, quantity: 3 },
    ]);
    const stale = /cart is no longer open.*edit wasn.t applied.*refresh/i;
    const line = oldBag
      .locator("article")
      .filter({ has: oldBag.getByLabel(`Quantity for ${first.sku}`) });
    await line.getByRole("spinbutton").fill("5");
    await checkoutDuringSave(oldBag, line);
    await expect(line.getByRole("alert")).toContainText(stale);
    expect(await openLines()).toEqual(original);
    for (const button of [correct, remove]) {
      await button.click();
      await expect(
        oldTrade.locator("form").filter({ has: button }).getByRole("alert"),
      ).toContainText(stale);
      expect(await openLines()).toEqual(original);
    }
    await expect(oldTrade.getByText(/nothing has been ordered/i)).toHaveCount(
      0,
    );
    await expect(oldBag).toHaveURL(`${shop}/cart`);
    await expect(line.getByRole("alert")).toBeVisible();

    // An edit in the new bag still works and checkout opens a different order.
    await current.getByLabel(`Quantity for ${second.sku}`).fill("0");
    await current
      .locator("article")
      .filter({ has: current.getByLabel(`Quantity for ${second.sku}`) })
      .getByRole("button", { name: "Update quantity" })
      .click();
    await expect(current.getByLabel(`Quantity for ${second.sku}`)).toHaveCount(
      0,
    );
    expect(await openLines()).toEqual([original[0]]);
    await current.getByRole("link", { name: "Continue to checkout" }).click();
    const orderB = await place(current);
    expect(orderB).not.toBe(orderA);

    const payment = (orderNumber: string) =>
      withDb((db) =>
        db.order.findUniqueOrThrow({
          where: { orderNumber },
          select: {
            paymentStatus: true,
            paid: true,
            payments: { select: { attempts: { select: { status: true } } } },
          },
        }),
      ).then(({ paid, ...order }) => ({ ...order, paid: paid.toFixed(2) }));
    const untouched = { paymentStatus: "UNPAID", paid: "0.00", payments: [] };
    const initiate = "Initiate test payment";
    const close = "Close order on this device";
    await page.getByRole("button", { name: initiate }).click();
    const alerts = page.getByRole("main").getByRole("alert");
    await expect(alerts).toContainText(
      /order is no longer open.*no test payment was started.*refresh status/i,
    );
    await expect(page.getByRole("button", { name: initiate })).toHaveCount(0);
    await page.getByRole("button", { name: close }).click();
    await expect(
      alerts.filter({ hasText: /no order was closed/i }),
    ).toContainText(/refresh status/i);
    expect(await payment(orderA)).toEqual(untouched);
    expect(await payment(orderB)).toEqual(untouched);
    await current.reload();
    await expect(current.getByRole("heading", { name: orderB })).toBeVisible();
    await current.getByRole("button", { name: initiate }).click();
    await expect(current.getByRole("status")).toContainText(
      "Test payment initiated",
    );
    expect(await payment(orderB)).toEqual({
      paymentStatus: "PENDING",
      paid: "0.00",
      payments: [{ attempts: [{ status: "PENDING" }] }],
    });
    expect(await payment(orderA)).toEqual(untouched);
    await current.getByRole("button", { name: close }).click();
    await expect(current.getByLabel("Order reference")).toBeVisible();
  } finally {
    await current.close();
    await oldTrade.close();
    await oldBag.close();
    await retire(f);
  }
});

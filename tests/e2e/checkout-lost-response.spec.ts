import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { PrismaClient } from "@prisma/client";
import { randomInt, randomUUID } from "node:crypto";
import { postMovement } from "../../apps/api/src/inventory/ledger";
import { assertTestEnvironment } from "../../scripts/test-environment";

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
// One disposable published option with known stock at the active pilot location.
const fixture = () =>
  withDb((db) =>
    db.$transaction(
      async (tx) => {
        const key = randomUUID().slice(0, 8);
        const { id: categoryId } = await tx.category.findUniqueOrThrow({
          where: { slug: "wigs" },
        });
        const { id: locationId } = await tx.location.findUniqueOrThrow({
          where: { code: process.env.PILOT_LOCATION_CODE || "NBO-SHOP" },
          select: { id: true },
        });
        const sku = `SYN-LOST-${key}`;
        const product = await tx.product.create({
          data: {
            categoryId,
            slug: `sample-lost-${key}`,
            name: `Synthetic confirmation study ${key}`,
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
                  price: "38.00",
                },
              ],
            },
          },
          select: { id: true, slug: true, variants: { select: { id: true } } },
        });
        const variantId = product.variants[0]!.id;
        await postMovement(tx, {
          locationId,
          variantId,
          quantityDelta: 6,
          type: "OPENING",
          referenceId: variantId,
          reason: "Synthetic lost-confirmation fixture",
        });
        return { productId: product.id, slug: product.slug, sku, variantId };
      },
      { timeout: 30000 },
    ),
  );
type Fixture = Awaited<ReturnType<typeof fixture>>;
const retire = (f: Fixture) =>
  withDb((db) =>
    db.product.update({
      where: { id: f.productId },
      data: { published: false, archived: true },
    }),
  );
// Every order and hold ever created for this fixture's option.
const placedFor = (f: Fixture) =>
  withDb((db) =>
    db.order.findMany({
      where: { items: { some: { variantId: f.variantId } } },
      select: {
        orderNumber: true,
        cartId: true,
        contactName: true,
        reservations: { select: { quantity: true, status: true } },
      },
    }),
  );
async function noAxeViolations(page: Page) {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
}
async function addOne(page: Page, f: Fixture) {
  await page.goto(`${shop}/shop/${f.slug}`);
  await page.getByRole("button", { name: "Add to bag" }).click();
  await expect(
    page.getByRole("heading", { name: "Shopping bag" }),
  ).toBeVisible();
}
async function fill(page: Page, name: string, phone: string) {
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Phone number").fill(phone);
  await page.getByRole("checkbox").check();
}
// The server committed, but the browser never received the confirmation or its cookies.
async function loseConfirmation(page: Page, place: () => Promise<void>) {
  const context = page.context();
  const before = await context.cookies();
  await place();
  await context.clearCookies();
  await context.addCookies(before);
}
const submittedPanel = (page: Page) =>
  page.getByRole("heading", { name: /This bag can.t be ordered again/ });

test("a lost confirmation is retrieved once with the same details, and a changed second tab never orders again", async ({
  page,
}) => {
  test.setTimeout(180000);
  const f = await fixture();
  const other = await page.context().newPage();
  try {
    const phone = `07${randomInt(10000000, 99999999)}`,
      name = "Synthetic lost confirmation",
      changed = "Synthetic other tab";
    await addOne(page, f);
    await page.getByRole("link", { name: "Continue to checkout" }).click();
    await other.goto(`${shop}/checkout`);
    await fill(page, name, phone);
    await fill(other, changed, phone);

    let reference = "";
    await loseConfirmation(page, async () => {
      await page.getByRole("button", { name: "Place test order" }).click();
      await expect(
        page.getByRole("heading", { name: "Order details" }),
      ).toBeVisible();
      reference = await page.getByRole("heading", { name: /^HI-/ }).innerText();
    });

    await other.getByRole("button", { name: "Place test order" }).click();
    const alert = other.getByRole("main").getByRole("alert");
    await expect(alert).toContainText(
      "An order was already created from this bag",
    );
    await expect(alert).toContainText(/didn.t place another/);
    await expect(alert).not.toContainText("Nothing was ordered");
    await expect(alert).toBeFocused();
    await expect(other.getByLabel("Full name")).toHaveValue(changed);

    await other.goto(`${shop}/cart`);
    await expect(submittedPanel(other)).toBeVisible();
    await expect(
      other.getByRole("link", { name: "Continue to checkout" }),
    ).toHaveCount(0);
    await expect(other.getByLabel(`Quantity for ${f.sku}`)).toHaveCount(0);
    await expect(
      other.getByRole("button", { name: "Update quantity" }),
    ).toHaveCount(0);
    await noAxeViolations(other);
    await addOne(other, f);
    await expect(submittedPanel(other)).toBeVisible();
    await expect(
      other.getByText("1 in this bag", { exact: true }),
    ).toBeVisible();

    await other
      .getByRole("link", { name: "Check with the same details" })
      .click();
    await expect(
      other.getByRole("heading", { name: "Check your order" }),
    ).toBeVisible();
    await expect(
      other.getByRole("button", { name: "Place test order" }),
    ).toHaveCount(0);
    await fill(other, changed, phone);
    await other.getByRole("button", { name: "Show my order" }).click();
    await expect(alert).toContainText(/exactly the same details/);
    await noAxeViolations(other);
    await fill(other, name, phone);
    await other.getByRole("button", { name: "Show my order" }).click();
    await expect(
      other.getByRole("heading", { name: "Order details" }),
    ).toBeVisible();
    await expect(other.getByRole("heading", { name: reference })).toBeVisible();
    await other.goto(`${shop}/cart`);
    await expect(
      other.getByRole("heading", { name: "Your bag is empty" }),
    ).toBeVisible();

    const orders = await placedFor(f);
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({
      orderNumber: reference,
      contactName: name,
      reservations: [{ quantity: 1, status: "ACTIVE" }],
    });
    expect(
      await withDb((db) =>
        db.cartItem.findMany({
          where: { cartId: orders[0]!.cartId! },
          select: { quantity: true },
        }),
      ),
    ).toEqual([{ quantity: 1 }]);
  } finally {
    await other.close();
    await retire(f);
  }
});

test("a finished tab is not reported as unordered, and starting a new bag keeps a different open bag", async ({
  page,
}) => {
  test.setTimeout(180000);
  const f = await fixture();
  const other = await page.context().newPage();
  try {
    const phone = `07${randomInt(10000000, 99999999)}`;
    await addOne(page, f);
    await page.getByRole("link", { name: "Continue to checkout" }).click();
    await other.goto(`${shop}/checkout`);
    await fill(page, "Synthetic first tab", phone);
    await fill(other, "Synthetic first tab", phone);
    await loseConfirmation(page, async () => {
      await page.getByRole("button", { name: "Place test order" }).click();
      await expect(
        page.getByRole("heading", { name: "Order details" }),
      ).toBeVisible();
      // With the confirmation received, the other tab's bag is no longer open on this device.
      await other.getByRole("button", { name: "Place test order" }).click();
      const alert = other.getByRole("main").getByRole("alert");
      await expect(alert).toContainText(/another tab or window/);
      await expect(alert).not.toContainText(
        /Nothing was ordered|add your items again/,
      );
    });

    await page.goto(`${shop}/cart`);
    await other.goto(`${shop}/cart`);
    await expect(submittedPanel(page)).toBeVisible();
    await expect(submittedPanel(other)).toBeVisible();
    await page.getByRole("button", { name: "Start a new bag" }).click();
    await expect(page).toHaveURL(`${shop}/shop`);
    await addOne(page, f);
    const quantity = page.getByLabel(`Quantity for ${f.sku}`);
    await expect(quantity).toHaveValue("1");

    // The stale tab's request finds an open bag on this device and keeps it.
    await other.getByRole("button", { name: "Start a new bag" }).click();
    await expect(other).toHaveURL(`${shop}/cart`);
    await expect(other.getByLabel(`Quantity for ${f.sku}`)).toHaveValue("1");
    await expect(
      other.getByRole("link", { name: "Continue to checkout" }),
    ).toBeVisible();

    const orders = await placedFor(f);
    expect(orders).toHaveLength(1);
    expect(orders[0]!.reservations).toEqual([
      { quantity: 1, status: "ACTIVE" },
    ]);
    expect(
      await withDb((db) =>
        db.cartItem.findMany({
          where: { variantId: f.variantId },
          select: {
            quantity: true,
            cart: { select: { order: { select: { id: true } } } },
          },
        }),
      ).then((lines) => lines.map((l) => [l.quantity, !!l.cart.order]).sort()),
    ).toEqual([
      [1, false],
      [1, true],
    ]);
  } finally {
    await other.close();
    await retire(f);
  }
});

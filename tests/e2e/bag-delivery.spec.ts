import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomInt, randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { postMovement } from "../../apps/api/src/inventory/ledger";
import { resolveOfflineIntent } from "../../scripts/offline-provider";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { takeStaffLoginSlot } from "./staff-login-window";

const shop = process.env.STOREFRONT_URL ?? "http://127.0.0.1:3100",
  erp = process.env.ERP_URL ?? "http://127.0.0.1:3101";

async function signIn(page: Page) {
  const password = process.env.SEED_PASSWORD;
  expect(password, "Local SEED_PASSWORD is required").toBeTruthy();
  await page.goto(`${erp}/login`);
  await page.getByLabel("Email address").fill("admin@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password!);
  await takeStaffLoginSlot();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
}
const cents = (text: string) =>
  Math.round(Number(text.replace(/[^\d.]/g, "")) * 100);
const row = (page: Page, label: string, scope = page.locator("main")) =>
  scope
    .locator("dl > div")
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator("dd");
async function noAxeViolations(page: Page) {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
}
// Local HTML report only; CI publishes outcome summaries, not screenshots.
async function evidence(page: Page, name: string) {
  await test.info().attach(name, {
    body: await page.screenshot({ fullPage: true }),
    contentType: "image/png",
  });
}

// One disposable published SKU with a known count at the active pilot location.
async function limitedStock(units: number) {
  assertTestEnvironment(process.env);
  const db = new PrismaClient();
  try {
    return await db.$transaction(
      async (tx) => {
        const key = randomUUID().slice(0, 8);
        const { id: categoryId } = await tx.category.findUniqueOrThrow({
          where: { slug: "wigs" },
        });
        const location = await tx.location.findUniqueOrThrow({
          where: { code: process.env.PILOT_LOCATION_CODE || "NBO-SHOP" },
          select: { id: true, branchId: true },
        });
        const { id: actorId } = await tx.user.findFirstOrThrow({
          where: {
            email: "inventory@example.test",
            branchId: location.branchId,
            active: true,
          },
          select: { id: true },
        });
        const product = await tx.product.create({
          data: {
            categoryId,
            slug: `sample-limited-${key}`,
            name: `Synthetic limited study ${key}`,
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
                  sku: `SYN-LTD-${key}`,
                  attributes: { Texture: "Wave", Length: "14 in" },
                  price: "45.00",
                },
              ],
            },
          },
          select: { id: true, slug: true, variants: { select: { id: true } } },
        });
        const variantId = product.variants[0]!.id;
        await postMovement(tx, {
          locationId: location.id,
          variantId,
          quantityDelta: units,
          type: "OPENING",
          referenceId: variantId,
          reason: "Synthetic limited-stock fixture",
        });
        return {
          productId: product.id,
          slug: product.slug,
          sku: `SYN-LTD-${key}`,
          variantId,
          locationId: location.id,
          actorId,
        };
      },
      { timeout: 30000 },
    );
  } finally {
    await db.$disconnect();
  }
}
type Fixture = Awaited<ReturnType<typeof limitedStock>>;
async function withDb<T>(work: (db: PrismaClient) => Promise<T>) {
  assertTestEnvironment(process.env);
  const db = new PrismaClient();
  try {
    return await work(db);
  } finally {
    await db.$disconnect();
  }
}
// Another channel sells a unit after the shopper's review loaded.
const sellElsewhere = (f: Fixture) =>
  withDb((db) =>
    db.$transaction((tx) =>
      postMovement(tx, {
        variantId: f.variantId,
        locationId: f.locationId,
        quantityDelta: -1,
        type: "ADJUSTMENT",
        actorId: f.actorId,
        referenceId: randomUUID(),
        reason: "Synthetic unit sold through another channel",
      }),
    ),
  );
const retire = (f: Fixture) =>
  withDb((db) =>
    db.product.update({
      where: { id: f.productId },
      data: { published: false, archived: true },
    }),
  );

test("@a11y an over-stock bag, invalid phone and a mid-checkout stock change are each corrected without losing the bag", async ({
  page,
}) => {
  test.setTimeout(180000);
  const f = await limitedStock(2);
  try {
    await page.goto(`${shop}/shop/${f.slug}`);
    await page.getByLabel("Quantity to add").fill("3");
    await page.getByRole("button", { name: "Add to cart" }).click();
    await expect(
      page.getByRole("heading", { name: "Your cart" }),
    ).toBeVisible();
    const quantity = page.getByLabel(`Quantity for ${f.sku}`);
    await expect(quantity).toHaveValue("3");
    await expect(quantity).toHaveAttribute("aria-invalid", "true");
    await expect(quantity).toHaveAccessibleDescription(
      `Only 2 of ${f.sku} can be ordered right now; your cart has 3. Choose 2 or fewer, or remove it.`,
    );
    await expect(
      page.getByRole("link", { name: "Continue to checkout" }),
    ).toHaveCount(0);
    await noAxeViolations(page);
    await evidence(page, "bag-stock-correction");
    await page
      .getByRole("button", { name: `Change to 2 for ${f.sku}` })
      .click();
    await expect(quantity).toHaveValue("2");
    await expect(quantity).not.toHaveAttribute("aria-invalid");
    await page.getByRole("link", { name: "Continue to checkout" }).click();
    await expect(
      page.getByRole("heading", { name: "Checkout", exact: true }),
    ).toBeVisible();
    const review = page.getByRole("heading", { name: "Your selection" }),
      confirm = page.getByRole("checkbox");
    const [reviewBox, confirmBox] = await Promise.all([
      review.boundingBox(),
      confirm.boundingBox(),
    ]);
    expect(reviewBox!.y).toBeLessThan(confirmBox!.y);
    expect(
      await review.evaluate(
        (heading, box) =>
          !!(
            heading.compareDocumentPosition(box!) &
            Node.DOCUMENT_POSITION_FOLLOWING
          ),
        await confirm.elementHandle(),
      ),
    ).toBe(true);
    const name = "Synthetic recovery shopper";
    await page.getByLabel("Full name").fill(name);
    await page.getByLabel("Phone number").fill("12345");
    await page.getByRole("button", { name: "Place test order" }).click();
    const alert = page.getByRole("main").getByRole("alert");
    await expect(alert).toContainText("Check the highlighted details");
    await expect(alert).toBeFocused();
    const phone = page.getByLabel("Phone number");
    await expect(phone).toHaveValue("12345");
    await expect(page.getByLabel("Full name")).toHaveValue(name);
    await expect(phone).toHaveAttribute("aria-invalid", "true");
    await expect(phone).toHaveAccessibleDescription(/valid Kenyan mobile/);
    await noAxeViolations(page);
    await evidence(page, "checkout-phone-correction");
    await alert.getByRole("link", { name: /valid Kenyan mobile/ }).click();
    await expect(phone).toBeFocused();
    const valid = `07${randomInt(10000000, 99999999)}`;
    await phone.fill(valid);
    await confirm.check();
    await sellElsewhere(f);
    await page.getByRole("button", { name: "Place test order" }).click();
    await expect(alert).toContainText(
      `Only 1 of ${f.sku} can be ordered right now; your cart has 2.`,
    );
    await expect(alert).toContainText("Nothing was ordered");
    await expect(phone).toHaveValue(valid);
    await page.getByRole("link", { name: "Review updated cart" }).click();
    await expect(quantity).toHaveValue("2");
    await page
      .getByRole("button", { name: `Change to 1 for ${f.sku}` })
      .click();
    await expect(quantity).toHaveValue("1");
    await page.getByRole("link", { name: "Continue to checkout" }).click();
    await page.getByLabel("Full name").fill(name);
    await phone.fill(valid);
    await confirm.check();
    await page.getByRole("button", { name: "Place test order" }).click();
    await expect(
      page.getByRole("heading", { name: "Order details" }),
    ).toBeVisible();
    await expect(row(page, "Items subtotal")).toHaveText("KES 45.00");
    await expect(row(page, "Pickup fee")).toHaveText("KES 0.00");
    await expect(row(page, "Total")).toHaveText("KES 45.00");
  } finally {
    await retire(f);
  }
});

test("@smoke the API's synthetic delivery fee carries through review, signed payment, staff dispatch and private tracking", async ({
  page,
}) => {
  test.setTimeout(240000);
  const fee = process.env.COMMERCE_TEST_DELIVERY_FEE_KES;
  expect(
    fee,
    "Start the isolated API with a synthetic COMMERCE_TEST_DELIVERY_FEE_KES",
  ).toMatch(/^(0|[1-9]\d{0,6})(\.\d{1,2})?$/);
  const feeCents = cents(fee!);
  const key = randomUUID().slice(0, 8),
    name = `Synthetic delivery shopper ${key}`,
    phone = `+2547${randomInt(10000000, 99999999)}`,
    address = `Synthetic Studio Lane ${key}, Westlands`;
  await page.goto(`${shop}/shop/sample-studio-wig`);
  await page.getByRole("button", { name: "Add to cart" }).click();
  await page.getByRole("link", { name: "Continue to checkout" }).click();
  const form = page.locator("form").filter({
    has: page.getByRole("button", { name: "Place test order" }),
  });
  const delivery = form.getByRole("radio", { name: /Delivery/ });
  const pickup = form.getByRole("radio", { name: /Pickup/ });
  const field = form.getByLabel("Delivery address");
  await expect(row(page, "Pickup fee", form)).toHaveText("KSh 0.00");
  const subtotal = cents(await row(page, "Items subtotal", form).innerText());
  await delivery.check();
  expect(cents(await row(page, "Delivery fee", form).innerText())).toBe(
    feeCents,
  );
  expect(cents(await row(page, "Order total", form).innerText())).toBe(
    subtotal + feeCents,
  );
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Phone number").fill(phone);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Place test order" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Enter a delivery address, or choose pickup.",
  );
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(delivery).toBeChecked();
  await expect(page.getByLabel("Phone number")).toHaveValue(phone);
  await evidence(page, "checkout-delivery-address");
  const addressLink = form.getByRole("alert").getByRole("link", {
    name: /Enter a delivery address/,
  });
  await addressLink.click();
  await expect(field).toBeFocused();
  await pickup.check();
  await expect(addressLink).toHaveCount(0);
  await delivery.check();
  await field.fill(address);
  await pickup.check();
  await expect(field).toBeHidden();
  expect(
    await form.evaluate((el: HTMLFormElement) =>
      new FormData(el).has("address"),
    ),
  ).toBe(false);
  await expect(row(page, "Pickup fee", form)).toHaveText("KSh 0.00");
  expect(cents(await row(page, "Order total", form).innerText())).toBe(
    subtotal,
  );
  await delivery.check();
  await expect(field).toHaveValue(address);
  expect(cents(await row(page, "Order total", form).innerText())).toBe(
    subtotal + feeCents,
  );
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Place test order" }).click();
  await expect(
    page.getByRole("heading", { name: "Order details" }),
  ).toBeVisible();
  const reference = await page
    .getByRole("heading", { name: /^HI-/ })
    .innerText();
  const breakdown = async () => {
    await expect(row(page, "Fulfilment")).toHaveText("Delivery");
    expect(cents(await row(page, "Items subtotal").innerText())).toBe(subtotal);
    expect(cents(await row(page, "Delivery fee").innerText())).toBe(feeCents);
    expect(cents(await row(page, "Total").innerText())).toBe(
      subtotal + feeCents,
    );
    await expect(page.getByText(address)).toHaveCount(0);
  };
  await breakdown();
  await page.getByRole("button", { name: "Initiate test payment" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Test payment initiated",
  );
  await resolveOfflineIntent("test", reference, "SUCCEEDED");
  await page.getByRole("link", { name: "Refresh status" }).click();
  await expect(page.getByText("Confirmed", { exact: true })).toBeVisible();
  expect(cents(await row(page, "Payment received").innerText())).toBe(
    subtotal + feeCents,
  );
  await signIn(page);
  await page.getByRole("link", { name: "Orders", exact: true }).click();
  await page.getByRole("link", { name: reference }).click();
  await expect(page.getByText(`Delivery · ${address}`)).toBeVisible();
  // Staff see the same persisted charges the shopper reviewed and paid.
  expect(cents(await row(page, "Items subtotal").innerText())).toBe(subtotal);
  expect(cents(await row(page, "Delivery fee").innerText())).toBe(feeCents);
  for (const label of ["Total", "Paid"]) {
    expect(cents(await row(page, label).innerText())).toBe(subtotal + feeCents);
  }
  await expect(row(page, "Discount")).toHaveText("KES 0.00");
  await expect(row(page, "Balance")).toHaveText("KES 0.00");
  await expect(row(page, "Tax")).toHaveCount(0);
  for (const stage of [
    "Processing",
    "Ready for dispatch",
    "Shipped",
    "Completed",
  ]) {
    await expect(
      page.getByText(`Next action: ${stage}`, { exact: true }),
    ).toBeVisible();
    await page.getByLabel("I confirm the status change.").check();
    await page.getByRole("button", { name: "Update order" }).click();
    await expect(
      page.locator("strong").filter({ hasText: new RegExp(`^${stage}$`) }),
    ).toBeVisible();
  }
  await page.goto(`${shop}/track`);
  await expect(page.getByText("Completed", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Order progress" }).getByRole("listitem"),
  ).toHaveText([
    /^Order: Pending payment · .*\(Nairobi\)$/,
    /^Order: Confirmed · /,
    /^Order: Processing · /,
    /^Order: Ready for dispatch · /,
    /^Order: Shipped · /,
    /^Order: Completed · /,
  ]);
  await breakdown();
  await expect(row(page, "Balance due")).toHaveText("KES 0.00");
  await noAxeViolations(page);
  await evidence(page, "delivery-tracking-completed");
});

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
const bagLines = (f: Fixture) =>
  withDb((db) =>
    db.cartItem.findMany({
      where: { variantId: f.variantId },
      select: {
        quantity: true,
        cart: { select: { order: { select: { id: true } } } },
      },
    }),
  ).then((lines) => lines.map((l) => [l.quantity, !!l.cart.order]).sort());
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
const alertOf = (page: Page) => page.getByRole("main").getByRole("alert");
const panel = (page: Page) => page.locator(".checkout-form");
const submittedPanel = (page: Page) =>
  page.getByRole("heading", { name: /This bag can.t be ordered again/ });

/**
 * A real interrupted response, with the browser's cookies untouched: the disposable database holds
 * this bag's own checkout lock, so the storefront's 12 s API timeout reports an unknown outcome;
 * the lock is then released and the API commits the order the browser never heard about.
 */
async function loseConfirmation(f: Fixture, place: () => Promise<void>) {
  const { cartId } = await withDb((db) =>
    db.cartItem.findFirstOrThrow({
      where: { variantId: f.variantId, cart: { order: { is: null } } },
      select: { cartId: true },
    }),
  );
  let release!: () => void, held!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  const locked = new Promise<void>((resolve) => (held = resolve));
  const holding = withDb((db) =>
    db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${`cart:${cartId}`}, 0))`;
        held();
        await released;
      },
      { maxWait: 5000, timeout: 60000 },
    ),
  );
  await Promise.race([locked, holding]);
  try {
    await place();
  } finally {
    release();
    await holding;
  }
  await expect
    .poll(async () => (await placedFor(f)).length, { timeout: 30000 })
    .toBe(1);
}
async function placeUnconfirmed(page: Page) {
  await page.getByRole("button", { name: "Place test order" }).click();
  await expect(alertOf(page)).toContainText(
    /couldn.t confirm whether your order was placed/,
    { timeout: 30000 },
  );
}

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
    // Before any entry the form says the details are fictional and the order is a pilot test.
    const notice = page.locator("#checkout-pilot-notice");
    await expect(notice).toContainText("use fictional details only");
    await expect(notice).toContainText(
      "takes no real payment, dispatches nothing and sends no message",
    );
    expect(
      await page.evaluate(() => {
        const note = document.getElementById("checkout-pilot-notice"),
          first = document.getElementById("checkout-name");
        return !!(
          note &&
          first &&
          note.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING
        );
      }),
    ).toBe(true);
    expect(
      await notice.evaluate(
        (n) =>
          n.querySelectorAll("[role]").length +
          (n.hasAttribute("role") ? 1 : 0),
      ),
    ).toBe(0);
    await other.goto(`${shop}/checkout`);
    await fill(page, name, phone);
    await fill(other, changed, phone);
    await loseConfirmation(f, () => placeUnconfirmed(page));

    // The timed-out attempt may have committed, so a blanked field is corrected for this attempt only.
    await page.getByLabel("Phone number").fill("");
    await page.getByRole("button", { name: "Place test order" }).click();
    await expect(alertOf(page)).toContainText(
      "Check the highlighted details. This attempt wasn’t sent.",
    );
    await expect(alertOf(page)).not.toContainText(
      /Nothing (?:was|has been) ordered/,
    );
    await expect(alertOf(page)).toBeFocused();
    await expect(page.getByLabel("Phone number")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    expect(await placedFor(f)).toHaveLength(1);

    // Different details are refused; only ways to find the existing order remain.
    await other.getByRole("button", { name: "Place test order" }).click();
    const alert = alertOf(other);
    await expect(alert).toContainText(
      "An order was already created from this bag",
    );
    await expect(alert).toContainText(/didn.t place another/);
    await expect(alert).not.toContainText(/Nothing (?:was|has been) ordered/);
    await expect(alert).toBeFocused();
    await expect(other.getByRole("button", { name: /Place test/ })).toHaveCount(
      0,
    );
    await expect(other.getByLabel("Full name")).toHaveCount(0);
    await expect(
      panel(other).getByRole("link", { name: "Track your order" }),
    ).toBeVisible();
    await noAxeViolations(other);

    await panel(other)
      .getByRole("button", { name: "Check your order" })
      .click();
    await expect(
      other.getByRole("heading", { name: "Check your order" }),
    ).toBeVisible();
    await expect(other.getByRole("button", { name: /Place test/ })).toHaveCount(
      0,
    );
    await expect(other.getByText(/Order total|Items subtotal/)).toHaveCount(0);

    // An incomplete check is corrected as a check, never as an unplaced order.
    await other.getByRole("button", { name: "Show my order" }).click();
    await expect(alert).toContainText(
      "Complete the highlighted details to look up this bag’s order",
    );
    await expect(alert).not.toContainText(/Nothing (?:was|has been) ordered/);
    await expect(alert).toBeFocused();
    await expect(alert.getByRole("link")).toHaveCount(3);
    await expect(other.getByLabel("Phone number")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
    await expect(other.locator("#checkout-confirm-error")).toContainText(
      "exactly the details you used for this bag’s order",
    );
    await expect(other.getByText(/Order total|Items subtotal/)).toHaveCount(0);
    await noAxeViolations(other);

    await fill(other, changed, phone);
    await other.getByRole("button", { name: "Show my order" }).click();
    await expect(alert).toContainText(
      /don.t match the order already made from this bag/,
    );
    await expect(alert).toContainText(/never places another order/);
    await expect(
      other.getByRole("button", { name: "Show my order" }),
    ).toBeVisible();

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
    await other.getByRole("button", { name: "Check a trade order" }).click();
    await expect(alert).toContainText("Sign in to the same customer account");
    await expect(
      other.getByRole("button", { name: /Place test|Show my order/ }),
    ).toHaveCount(0);
    await expect(
      other.getByText(/Trade quote|Items subtotal|Order total/),
    ).toHaveCount(0);
    await addOne(other, f);
    await expect(submittedPanel(other)).toBeVisible();
    await expect(
      other.getByText("1 in this bag", { exact: true }),
    ).toBeVisible();

    await other
      .getByRole("button", { name: "Check with the same details" })
      .click();
    await fill(other, name, phone);
    await other.getByRole("button", { name: "Show my order" }).click();
    await expect(
      other.getByRole("heading", { name: "Order details" }),
    ).toBeVisible();
    const reference = await other
      .getByRole("heading", { name: /^HI-/ })
      .innerText();

    // The original tab's form is now stale: it isn't told that nothing was ordered.
    await fill(page, name, phone);
    await page.getByRole("button", { name: "Place test order" }).click();
    await expect(alertOf(page)).toContainText(/another tab or window/);
    await expect(alertOf(page)).not.toContainText(
      /Nothing (?:was|has been) ordered|add your items again/,
    );
    await page.goto(`${shop}/cart`);
    await expect(
      page.getByText("Your bag is empty", { exact: true }),
    ).toBeVisible();

    const orders = await placedFor(f);
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({
      orderNumber: reference,
      contactName: name,
      reservations: [{ quantity: 1, status: "ACTIVE" }],
    });
    expect(await bagLines(f)).toEqual([[1, true]]);
  } finally {
    await other.close();
    await retire(f);
  }
});

test("a changed catalogue ends in tracking guidance, and stale tabs never order or discard a new bag", async ({
  page,
}) => {
  test.setTimeout(180000);
  const f = await fixture();
  const staleCheck = await page.context().newPage();
  const staleBag = await page.context().newPage();
  const staleConflict = await page.context().newPage();
  try {
    const phone = `07${randomInt(10000000, 99999999)}`,
      name = "Synthetic catalogue change";
    await addOne(page, f);
    await page.getByRole("link", { name: "Continue to checkout" }).click();
    await fill(page, name, phone);
    await staleConflict.goto(`${shop}/checkout`);
    await fill(staleConflict, "Synthetic changed details", phone);
    await loseConfirmation(f, () => placeUnconfirmed(page));
    await staleConflict
      .getByRole("button", { name: "Place test order" })
      .click();
    await expect(alertOf(staleConflict)).toContainText(
      "An order was already created",
    );
    const check = panel(staleConflict).getByRole("button", {
      name: "Check your order",
    });
    await expect(check).toBeVisible();

    // The disposable option's price changes after the order, so its exact review can't be rebuilt.
    await withDb((db) =>
      db.productVariant.update({
        where: { id: f.variantId },
        data: { price: "41.00" },
      }),
    );
    await staleCheck.goto(`${shop}/checkout`);
    await expect(
      staleCheck.getByRole("heading", { name: "Check your order" }),
    ).toBeVisible();
    await staleBag.goto(`${shop}/cart`);
    await expect(submittedPanel(staleBag)).toBeVisible();

    await page.goto(`${shop}/checkout`);
    await fill(page, name, phone);
    await page.getByRole("button", { name: "Show my order" }).click();
    const alert = alertOf(page);
    await expect(alert).toContainText(/try once more/);
    await page.getByRole("checkbox").uncheck();
    await page.getByRole("button", { name: "Show my order" }).click();
    await expect(alert).toContainText("Complete the highlighted details");
    await fill(page, name, phone);
    await page.getByRole("button", { name: "Show my order" }).click();
    await expect(alert).toContainText(/still don.t match.*can.t be shown here/);
    await expect(alert).not.toContainText(/Nothing (?:was|has been) ordered/);
    await expect(alert).toBeFocused();
    await expect(
      page.getByRole("button", { name: "Show my order" }),
    ).toHaveCount(0);
    await expect(
      panel(page).getByRole("link", { name: "Track your order" }),
    ).toBeVisible();
    await expect(
      panel(page).getByRole("link", { name: "Contact the team" }),
    ).toBeVisible();
    await noAxeViolations(page);

    await page.goto(`${shop}/cart`);
    await page.getByRole("button", { name: "Start a new bag" }).click();
    await expect(page).toHaveURL(`${shop}/shop`);
    await addOne(page, f);
    await expect(page.getByLabel(`Quantity for ${f.sku}`)).toHaveValue("1");

    // Neither recovery entry may take the shopper to the replacement bag's checkout.
    await check.click();
    await staleBag
      .getByRole("button", { name: "Check with the same details" })
      .click();
    for (const tab of [staleConflict, staleBag]) {
      const main = tab.getByRole("main");
      await expect(alertOf(tab)).toContainText(
        /bag on this device has changed/,
      );
      await expect(
        main.getByRole("button", { name: /Place test|Show my order/ }),
      ).toHaveCount(0);
      await expect(
        main.getByText(/Order total|Items subtotal|Subtotal:/),
      ).toHaveCount(0);
      await expect(main.getByLabel("Full name")).toHaveCount(0);
      await expect(
        main.getByRole("link", { name: "Track your order" }),
      ).toBeVisible();
      await expect(
        main.getByRole("link", { name: "Contact the team" }),
      ).toBeVisible();
    }

    // A check left open from the earlier bag never reaches the new, open bag.
    await fill(staleCheck, name, phone);
    await staleCheck.getByRole("button", { name: "Show my order" }).click();
    await expect(alertOf(staleCheck)).toContainText(
      /changed since this page loaded.*didn.t change your current bag/,
    );
    await expect(
      staleCheck.getByRole("button", { name: "Show my order" }),
    ).toHaveCount(0);

    // A stale "Start a new bag" keeps the open bag.
    await staleBag.getByRole("button", { name: "Start a new bag" }).click();
    await expect(staleBag).toHaveURL(`${shop}/cart`);
    await expect(staleBag.getByLabel(`Quantity for ${f.sku}`)).toHaveValue("1");
    await expect(
      staleBag.getByRole("link", { name: "Continue to checkout" }),
    ).toBeVisible();

    const orders = await placedFor(f);
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({
      contactName: name,
      reservations: [{ quantity: 1, status: "ACTIVE" }],
    });
    expect(await bagLines(f)).toEqual([
      [1, false],
      [1, true],
    ]);
  } finally {
    await staleConflict.close();
    await staleCheck.close();
    await staleBag.close();
    await retire(f);
  }
});

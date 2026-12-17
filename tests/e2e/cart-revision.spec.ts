import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { postMovement } from "../../apps/api/src/inventory/ledger";

const shopTools = (page: Page) =>
  page.getByRole("navigation", { name: "Your shop" });
const cartLink = (page: Page, name: string) =>
  shopTools(page).getByRole("link", { name, exact: true });

async function lengthChoice(db: PrismaClient, key: string, name: string) {
  return db.$transaction(
    async (tx) => {
      const { id: categoryId } = await tx.category.findUniqueOrThrow({
        where: { slug: "wigs" },
      });
      const { id: locationId } = await tx.location.findUniqueOrThrow({
        where: { code: process.env.PILOT_LOCATION_CODE || "NBO-SHOP" },
      });
      const product = await tx.product.create({
        data: {
          categoryId,
          slug: `sample-length-${key}`,
          name,
          description: "Isolated browser fixture.",
          published: true,
          media: {
            create: {
              url: "/illustrations/straight.svg",
              alt: "Straight sample",
              position: 0,
            },
          },
          variants: {
            create: [
              {
                sku: `SYN-L14-${key}`,
                attributes: { Length: "14 in" },
                price: "110.00",
              },
              {
                sku: `SYN-L16-${key}`,
                attributes: { Length: "16 in" },
                price: "120.00",
              },
              {
                sku: `SYN-L18-${key}`,
                attributes: { Length: "18 in" },
                price: "130.00",
              },
              {
                sku: `SYN-L22-${key}`,
                attributes: { Length: "22 in" },
                price: "150.00",
              },
            ],
          },
        },
        select: { id: true, variants: { select: { id: true, sku: true } } },
      });
      const [short, mid, long, soldOut] = [14, 16, 18, 22].map((n) =>
        product.variants.find((v) => v.sku === `SYN-L${n}-${key}`)!,
      );
      for (const { id } of [short!, mid!, long!])
        await postMovement(tx, {
          locationId,
          variantId: id,
          quantityDelta: 5,
          type: "OPENING",
          referenceId: id,
          reason: "Synthetic one-click fixture",
        });
      return {
        id: product.id,
        short: short!,
        mid: mid!,
        long: long!,
        soldOut: soldOut!,
      };
    },
    { timeout: 30000 },
  );
}

/** Another channel sells the last units, through the ledger, after the shopper's page was shown. */
async function sellOut(db: PrismaClient, variantId: string, units: number) {
  await db.$transaction(async (tx) => {
    const { id: locationId, branchId } = await tx.location.findUniqueOrThrow({
      where: { code: process.env.PILOT_LOCATION_CODE || "NBO-SHOP" },
    });
    const actor = await tx.user.findFirstOrThrow({
      where: { email: "inventory@example.test", branchId, active: true },
      select: { id: true },
    });
    await postMovement(tx, {
      locationId,
      variantId,
      quantityDelta: -units,
      type: "ADJUSTMENT",
      actorId: actor.id,
      referenceId: randomUUID(),
      reason: "Synthetic sale elsewhere",
    });
  });
}

test("@smoke one-click add keeps the shopper in place, the header counts pieces, and the cart switches options without losing another window's edit", async ({
  page,
}) => {
  test.setTimeout(180000);
  assertTestEnvironment(process.env);
  const db = new PrismaClient();
  const key = randomUUID(),
    name = `Synthetic length choice ${key.slice(0, 8)}`;
  let productId: string | undefined;
  try {
    const f = await lengthChoice(db, key, name);
    productId = f.id;

    await page.goto("/");
    await expect(cartLink(page, "Cart, empty")).toBeVisible();
    const quick = page.getByRole("button", { name: /^Add to cart: / }).first();
    await quick.scrollIntoViewIfNeeded();
    const card = page.locator(".product-card").filter({ has: quick });
    const scrolled = await page.evaluate(() => scrollY);
    await quick.click();
    await expect(card.getByRole("status")).toContainText(/to your cart/);
    await expect(card.getByRole("link", { name: "View cart" })).toBeVisible();
    await expect(cartLink(page, "Cart, 1 piece")).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/");
    expect(
      Math.abs((await page.evaluate(() => scrollY)) - scrolled),
    ).toBeLessThan(4);

    await page.goto(`/shop?q=${encodeURIComponent(name)}`);
    const item = page.getByRole("article").filter({
      has: page.getByRole("heading", { name, exact: true }),
    });
    const choice = item.getByLabel(`Option for ${name}`);
    const chosen = item.locator(".quick-choice");
    // The card's price, the visible choice and the one-click add all name the same option, by its own price.
    await expect(item.locator(".card-meta")).toHaveText(
      /From KSh 110\.00\s*4 lengths/,
    );
    await expect(choice).toHaveValue(f.short.id);
    await expect(chosen).toHaveText(/KSh 110\.00\s*5 available/);
    await expect(
      choice.locator(`option[value="${f.soldOut.id}"]`),
    ).toBeDisabled();
    await item
      .getByRole("button", { name: `Add to cart: ${name}, Length: 14 in` })
      .click();
    await expect(item.getByRole("status")).toContainText(
      `(SKU ${f.short.sku}) to your cart. Your cart has 2 pieces.`,
    );
    // Picking another option clears the confirmation, so it never reads as if the new choice was added.
    await choice.selectOption(f.long.id);
    await expect(item.getByRole("status")).toHaveCount(0);
    await expect(chosen).toHaveText(/KSh 130\.00\s*5 available/);
    await item
      .getByRole("button", { name: `Add to cart: ${name}, Length: 18 in` })
      .click();
    await expect(item.getByRole("status")).toContainText(
      `(SKU ${f.long.sku}) to your cart. Your cart has 3 pieces.`,
    );
    // After the add the list, its price and stock, and the button all still name 18 in, and the button itself
    // confirms the add even when the status below it is out of view. The list is read at once, without retrying:
    // a form reset would show the first option until the next render.
    expect(await choice.inputValue()).toBe(f.long.id);
    await expect(chosen).toHaveText(/KSh 130\.00\s*5 available/);
    const addedLong = item.getByRole("button", {
      name: `Added: ${name}, Length: 18 in`,
    });
    await expect(addedLong).toBeEnabled();
    // Pressing it again adds exactly that option again.
    await addedLong.click();
    await expect(item.getByRole("status")).toContainText(
      `(SKU ${f.long.sku}) to your cart. Your cart has 4 pieces.`,
    );
    await expect(choice).toHaveValue(f.long.id);
    await expect(
      item.getByRole("button", { name: `Add to cart: ${name}, Length: 18 in` }),
    ).toBeVisible();
    await cartLink(page, "Cart, 4 pieces").click();
    await expect(
      page.getByRole("heading", { name: "Your cart" }),
    ).toBeVisible();

    // Switching the 18 in line to 14 in merges it into the existing 14 in line.
    const longLine = page.getByRole("article").filter({ hasText: f.long.sku });
    await expect(longLine).toContainText("KSh 130.00 each");
    const lineChoice = longLine.getByLabel(`Option for ${f.long.sku}`);
    await expect(
      lineChoice.locator(`option[value="${f.soldOut.id}"]`),
    ).toBeDisabled();
    await lineChoice.selectOption(f.short.id);
    await expect(longLine.locator(".quick-choice")).toContainText(
      "KSh 110.00 each",
    );
    await longLine
      .getByRole("button", { name: `Change option for ${f.long.sku}` })
      .click();
    const shortLine = page
      .getByRole("article")
      .filter({ hasText: f.short.sku });
    const shortQuantity = shortLine.getByLabel(`Quantity for ${f.short.sku}`);
    await expect(
      page.getByRole("article").filter({ hasText: f.long.sku }),
    ).toHaveCount(0);
    await expect(shortQuantity).toHaveValue("3");
    await expect(cartLink(page, "Cart, 4 pieces")).toBeVisible();

    // 18 in sells out after this page was shown: the switch is refused and the 14 in line stays as it was.
    await shortLine
      .getByLabel(`Option for ${f.short.sku}`)
      .selectOption(f.long.id);
    await sellOut(db, f.long.id, 5);
    await shortLine
      .getByRole("button", { name: `Change option for ${f.short.sku}` })
      .click();
    await expect(shortLine.getByRole("alert")).toContainText(
      "Your cart still has the option you chose before.",
    );
    await expect(
      shortLine.locator(`option[value="${f.long.id}"]`),
    ).toBeDisabled();
    // The list and its price and stock return together to the option the line still has.
    await expect(shortLine.getByLabel(`Option for ${f.short.sku}`)).toHaveValue(
      f.short.id,
    );
    await expect(shortLine.locator(".quick-choice")).toHaveText(
      /KSh 110\.00 each\s*5 available/,
    );
    await expect(shortQuantity).toHaveValue("3");
    await expect(
      page.getByRole("article").filter({ hasText: f.long.sku }),
    ).toHaveCount(0);

    // A second window still shows quantity 3; once the first saves 4, its stale switch must not overwrite it.
    const stale = await page.context().newPage();
    await stale.goto("/cart");
    const staleLine = stale
      .getByRole("article")
      .filter({ hasText: f.short.sku });
    await expect(
      staleLine.getByLabel(`Quantity for ${f.short.sku}`),
    ).toHaveValue("3");
    await shortQuantity.fill("4");
    await shortQuantity.press("Enter");
    // The saved result, rendered by the server: the cart's own count.
    await expect(cartLink(page, "Cart, 5 pieces")).toBeVisible();
    await staleLine
      .getByLabel(`Option for ${f.short.sku}`)
      .selectOption(f.mid.id);
    await staleLine
      .getByRole("button", { name: `Change option for ${f.short.sku}` })
      .click();
    await expect(staleLine.getByRole("alert")).toContainText(
      "This item changed in another window",
    );
    await expect(staleLine.getByLabel(`Option for ${f.short.sku}`)).toHaveValue(
      f.short.id,
    );
    await expect(staleLine.locator(".quick-choice")).toHaveText(
      /KSh 110\.00 each\s*5 available/,
    );
    await stale.reload();
    await expect(
      stale
        .getByRole("article")
        .filter({ hasText: f.short.sku })
        .getByLabel(`Quantity for ${f.short.sku}`),
    ).toHaveValue("4");
    await expect(
      stale.getByRole("article").filter({ hasText: f.mid.sku }),
    ).toHaveCount(0);
    await expect(cartLink(stale, "Cart, 5 pieces")).toBeVisible();
    await stale.close();
  } finally {
    if (productId)
      await db.product.update({
        where: { id: productId },
        data: { published: false, archived: true },
      });
    await db.$disconnect();
  }
});

test("the product page keeps a non-default option, its price and quantity after adding, so the next add is the same SKU", async ({
  page,
}) => {
  test.setTimeout(120000);
  assertTestEnvironment(process.env);
  const db = new PrismaClient();
  const key = randomUUID(),
    name = `Synthetic detail choice ${key.slice(0, 8)}`;
  let productId: string | undefined;
  try {
    const f = await lengthChoice(db, key, name);
    productId = f.id;
    await page.goto(`/shop/sample-length-${key}`);
    const detail = page.locator(".product-detail");
    const radio = (sku: string) =>
      detail.getByRole("radio", { name: new RegExp(sku) });
    const selected = detail.locator(".record");
    const quantity = detail.getByLabel("Quantity to add");
    await expect(radio(f.short.sku)).toBeChecked();
    await radio(f.long.sku).check();
    await quantity.fill("2");
    await expect(selected).toContainText("KSh 130.00 · 5 available");
    await detail
      .getByRole("button", { name: "Add to cart", exact: true })
      .click();
    await expect(detail.getByRole("status")).toContainText(
      `Added 2 × ${name}, Length: 18 in (SKU ${f.long.sku}) to your cart. Your cart has 2 pieces.`,
    );
    // Read at once, without retrying: a form reset would check the first option until the next render, which is
    // exactly while the button invites a second press. The option, price, stock and quantity stay as chosen.
    expect(await radio(f.long.sku).isChecked()).toBe(true);
    expect(await radio(f.short.sku).isChecked()).toBe(false);
    expect(await quantity.inputValue()).toBe("2");
    const again = detail.getByRole("button", { name: "Added", exact: true });
    await expect(again).toBeEnabled();
    await again.click();
    await expect(detail.getByRole("status")).toContainText(
      `Added 2 × ${name}, Length: 18 in (SKU ${f.long.sku}) to your cart. Your cart has 4 pieces.`,
    );
    await expect(radio(f.long.sku)).toBeChecked();
    await expect(selected).toContainText("Length: 18 in");
    await expect(selected).toContainText("KSh 130.00 · 5 available");
    await expect(cartLink(page, "Cart, 4 pieces")).toBeVisible();

    await page.goto("/cart");
    await expect(
      page
        .getByRole("article")
        .filter({ hasText: f.long.sku })
        .getByLabel(`Quantity for ${f.long.sku}`),
    ).toHaveValue("4");
    await expect(
      page.getByRole("article").filter({ hasText: f.short.sku }),
    ).toHaveCount(0);
  } finally {
    if (productId)
      await db.product.update({
        where: { id: productId },
        data: { published: false, archived: true },
      });
    await db.$disconnect();
  }
});

test("pages never wait for the cart count, and no loading screen replaces the page between them", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const seen: boolean[] = [];
    (window as unknown as { loadingSeen: boolean[] }).loadingSeen = seen;
    new MutationObserver(() => {
      if (
        document
          .querySelector("main")
          ?.textContent?.includes("Loading the latest details")
      )
        seen.push(true);
    }).observe(document, { subtree: true, childList: true });
  });
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let counts = 0;
  await page.route("**/cart/summary", async (route) => {
    counts += 1;
    await held;
    await route.continue();
  });
  await page.goto("/cart");
  await expect(
    page.getByRole("heading", { name: "Your cart", exact: true }),
  ).toBeVisible();
  await shopTools(page).getByRole("link", { name: "Account" }).click();
  await expect(
    page.getByRole("heading", { name: "Test account sign-in" }),
  ).toBeVisible();
  await page.locator(".home-link").click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator("main h1").first()).toBeVisible();
  // Every page arrived while each count was still held back; the empty cart page published its own count.
  expect(counts).toBeGreaterThanOrEqual(3);
  await expect(cartLink(page, "Cart, empty")).toBeVisible();
  release();
  await expect(cartLink(page, "Cart, empty")).toBeVisible();

  // A slow page keeps the current one in place and shows the progress bar after a moment, then clears it.
  await page.route("**/account?*", async (route) => {
    const headers = route.request().headers();
    if (headers.rsc && !headers["next-router-prefetch"])
      await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.continue();
  });
  const progress = page.locator(".nav-progress[data-active]");
  await shopTools(page).getByRole("link", { name: "Account" }).click();
  await expect(progress).toHaveCount(1);
  await expect(page.locator("main h1").first()).not.toHaveText(
    "Test account sign-in",
  );
  await expect(
    page.getByRole("heading", { name: "Test account sign-in" }),
  ).toBeVisible();
  await expect(progress).toHaveCount(0);
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { loadingSeen: boolean[] }).loadingSeen.length,
    ),
  ).toBe(0);
});

import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomInt, randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { postMovement } from "../../apps/api/src/inventory/ledger";
import type { RetailProduct } from "../../packages/contracts";

const shop = process.env.STOREFRONT_URL ?? "http://127.0.0.1:3100";

async function checkMedia(page: Page) {
  for (const image of await page.locator("main img").all()) {
    await image.scrollIntoViewIfNeeded();
    await expect
      .poll(() =>
        image.evaluate(
          (img: HTMLImageElement) => img.complete && img.naturalWidth > 0,
        ),
      )
      .toBe(true);
  }
}

test("@smoke @a11y a texture selection remains identifiable through bag, checkout and tracking", async ({
  page,
  request,
}) => {
  test.setTimeout(180000);
  const api = process.env.API_BASE_URL ?? "http://127.0.0.1:4100/api/v1";
  const response = await request.get(`${api}/store/products/sample-curl-halo`);
  expect(response.ok()).toBe(true);
  const published: RetailProduct = await response.json();
  const option = published.variants.find(
    (v) => v.attributes.Texture === "Curly" && v.available > 0,
  );
  expect(
    option,
    "Curly selection must have a sellable synthetic option",
  ).toBeDefined();
  const price = `KSh ${Number(option!.price).toLocaleString("en-KE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  async function checkSelectedLine() {
    const main = page.getByRole("main");
    await expect(
      main.getByRole("heading", { name: published.name, exact: true }),
    ).toBeVisible();
    for (const [key, value] of Object.entries(option!.attributes))
      await expect(
        main.getByText(`${key}: ${value}`, { exact: false }),
      ).toBeVisible();
    await expect(
      main.getByText(`SKU: ${option!.sku}`, { exact: true }),
    ).toBeVisible();
    await expect(
      main.getByRole("img", { name: /illustrative photo.*Curly/i }),
    ).toHaveAttribute("src", "/photos/catalogue/curly.webp");
    await checkMedia(page);
  }
  await page.goto(shop);
  const chooser = page.getByRole("navigation", { name: "Shop by texture" });
  const shelf = page.getByRole("region", { name: "Shop the edit" });
  async function checkShelf(texture?: string) {
    const listing = await request.get(`${api}/store/products`, {
      params: {
        page: 1,
        pageSize: texture ? 4 : 100,
        ...(texture ? { texture } : {}),
      },
    });
    expect(listing.ok()).toBe(true);
    const { items }: { items: RetailProduct[] } = await listing.json();
    expect(items.length).toBeGreaterThan(0);
    const cards = shelf.locator(".product-link");
    const href = (item: RetailProduct) =>
      `/shop/${item.slug}${texture ? `?texture=${texture}` : ""}`;
    await expect(shelf.getByRole("heading", { level: 2 })).toHaveText(
      texture ? `${texture} selection` : "Shop the edit",
    );
    if (texture) {
      // A texture keeps the catalogue's own order.
      await expect(cards).toHaveCount(items.length);
      for (const [i, item] of items.entries()) {
        await expect(cards.nth(i)).toHaveAttribute("href", href(item));
        await expect(cards.nth(i).getByRole("heading")).toHaveText(item.name);
      }
      return;
    }
    // Unfiltered, the shelf leads with distinct in-stock products from as many ranges as possible.
    const inStock = items.filter((i) =>
      i.variants.some((v) => v.available > 0),
    );
    await expect(cards).toHaveCount(Math.min(4, items.length));
    const shown = await cards.evaluateAll((links) =>
      links.map((a) => a.getAttribute("href")),
    );
    expect(new Set(shown).size).toBe(shown.length);
    const picked = shown.map((h) => items.find((i) => href(i) === h));
    expect(picked.every(Boolean)).toBe(true);
    const leads = picked.slice(0, Math.min(4, inStock.length));
    expect(leads.every((p) => p!.variants.some((v) => v.available > 0))).toBe(
      true,
    );
    expect(new Set(leads.map((p) => p!.category.slug)).size).toBe(
      Math.min(leads.length, new Set(inStock.map((i) => i.category.slug)).size),
    );
  }
  await checkShelf();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await chooser.getByRole("link", { name: "Straight", exact: true }).click();
  await expect(
    chooser.getByRole("link", { name: "Straight", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await checkShelf("Straight");
  await chooser.getByRole("link", { name: "Curly", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(
    chooser.getByRole("link", { name: "Curly", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    chooser.getByRole("link", { name: "Straight", exact: true }),
  ).not.toHaveAttribute("aria-current");
  await checkShelf("Curly");
  await checkMedia(page);
  await shelf.getByRole("link", { name: "View selection" }).click();
  await expect(page.getByLabel("Texture", { exact: true })).toHaveValue(
    "Curly",
  );
  await page.getByLabel("Search products").fill(option!.sku);
  await page.getByRole("button", { name: "Search" }).click();
  const product = page.getByRole("link").filter({
    has: page.getByRole("heading", { name: published.name, exact: true }),
  });
  await expect(product).toContainText(`SKU: ${option!.sku}`);
  await expect(product).toContainText(price);
  await expect(product).toContainText(`${option!.available} available`);
  await product.click();
  await expect(
    page.getByRole("radio", { name: /Texture: Curly/ }),
  ).toBeChecked();
  await checkMedia(page);
  await page.getByRole("button", { name: "Add to cart" }).click();
  await expect(page.getByRole("heading", { name: "Your cart" })).toBeVisible();
  await expect(page.getByLabel(`Quantity for ${option!.sku}`)).toHaveValue("1");
  await checkSelectedLine();
  await page.getByRole("link", { name: "Continue to checkout" }).click();
  await expect(page.getByRole("heading", { name: "Checkout" })).toBeVisible();
  await checkSelectedLine();
  await page.getByLabel("Full name").fill("Synthetic curl shopper");
  await page
    .getByLabel("Phone number")
    .fill(`+2547${randomInt(10000000, 99999999)}`);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Place test order" }).click();
  await expect(
    page.getByRole("heading", { name: "Order details" }),
  ).toBeVisible();
  await checkSelectedLine();
});

test("customer links explain showrooms, fulfilment and pilot limits", async ({
  page,
}) => {
  await page.goto(shop);
  const footer = page.getByRole("navigation", { name: "Customer links" });
  await footer.getByRole("link", { name: "About Hair Innovate" }).click();
  const main = page.getByRole("main");
  await expect(
    main.getByRole("heading", { name: "About Hair Innovate" }),
  ).toBeVisible();
  await expect(main).toContainText("Nairobi and Mombasa");
  await main.getByRole("link", { name: "Read the shopping guide" }).click();
  const index = main.getByRole("navigation", { name: "In this guide" });
  for (const title of [
    "Pickup & delivery",
    "Frequently asked questions",
    "Pilot data, returns & terms",
  ]) {
    await index.getByRole("link", { name: title, exact: true }).click();
    await expect(
      main.getByRole("heading", { name: title, exact: true }),
    ).toBeInViewport();
  }
  await expect(main).toContainText(
    "Use fictional names, phone numbers and delivery addresses",
  );
  await expect(main).toContainText(
    "ask Hair Innovate to confirm the conditions for that item",
  );
  await main.getByRole("link", { name: "Contact Hair Innovate" }).click();
  await expect(
    main.getByRole("heading", { name: "Contact & showrooms" }),
  ).toBeVisible();
  await expect(
    main.getByText(/ask your pilot or training contact, not a showroom/i),
  ).toBeVisible();
  await expect(
    main.getByText(
      "Delivery within Kenya depends on your destination. Confirm availability, the fee and expected timing before ordering.",
    ),
  ).toBeVisible();
  await expect(main).not.toContainText("Delivery is available across Kenya");
  const warning = main.getByRole("note");
  const contacts = main.getByRole("link");
  await expect(warning).toBeVisible();
  await expect(warning.or(contacts).first()).toHaveRole("note");
  await expect(warning).toContainText("These are real business contacts");
  await expect(warning).toContainText(
    "Never send test orders, personal details or private codes",
  );
  const targets = {
    "+254 712 343 325": "tel:+254712343325",
    "Open WhatsApp": "https://wa.me/254712343325",
    Instagram: "https://www.instagram.com/human.hair.centre.kenya/",
    TikTok: "https://www.tiktok.com/@hairinnovate",
    X: "https://x.com/hair_innovate",
    Facebook: "https://www.facebook.com/HumanHairCentreKenyaHairInnovateKe/",
  };
  await expect(contacts).toHaveCount(Object.keys(targets).length);
  for (const [name, href] of Object.entries(targets)) {
    const link = main.getByRole("link", { name, exact: true });
    await expect(link).toHaveAttribute("href", href);
    await expect(link).toHaveAccessibleDescription(/real business contacts/);
  }

  await footer.getByRole("link", { name: "Customer account" }).click();
  await expect(
    main.getByRole("heading", { name: "Test account sign-in" }),
  ).toBeVisible();
  const guidance = main.getByText(/only with the test account provided/i);
  await expect(guidance).toBeVisible();
  await expect(guidance.or(main.locator("input")).first()).toContainText(
    "Never enter your personal phone number or password",
  );
  for (const label of ["Phone number", "Password"]) {
    const field = main.getByLabel(label, { exact: true });
    await expect(field).toBeVisible();
    await expect(field).toHaveAccessibleDescription(/test account provided/);
  }
  await expect(
    main.getByRole("link", { name: "Shop as a guest" }),
  ).toHaveAttribute("href", "/shop");
});

test("exact SKU search and sharing preserve the option through the bag and never substitute after a catalogue edit", async ({
  page,
  browser,
}) => {
  test.setTimeout(180000);
  assertTestEnvironment(process.env);
  const db = new PrismaClient();
  const key = randomUUID(),
    slug = `sample-share-${key}`,
    name = "Synthetic two-texture study";
  const recipient = await browser.newPage();
  let productId: string | undefined;
  try {
    const product = await db.$transaction(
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
            slug,
            name,
            description: "Isolated browser fixture.",
            published: true,
            media: {
              create: [
                {
                  url: "/illustrations/straight.svg",
                  alt: "Straight sample",
                  position: 0,
                },
                {
                  url: "/illustrations/curly.svg",
                  alt: "Curly sample",
                  position: 1,
                },
              ],
            },
            variants: {
              create: [
                {
                  sku: `SYN-A-${key}`,
                  attributes: { Texture: "Straight", Length: "10 in" },
                  price: "30.00",
                },
                {
                  sku: `SYN-A2-${key}`,
                  attributes: { Texture: "Curly", Length: "12 in" },
                  price: "35.00",
                },
                {
                  sku: `SYN-B-${key}`,
                  attributes: { Texture: "Curly", Length: "18 in" },
                  price: "48.50",
                },
              ],
            },
          },
          select: { id: true, variants: { select: { id: true, sku: true } } },
        });
        for (const { id } of product.variants)
          await postMovement(tx, {
            locationId,
            variantId: id,
            quantityDelta: 1,
            type: "OPENING",
            referenceId: id,
            reason: "Synthetic share fixture",
          });
        return product;
      },
      { timeout: 30000 },
    );
    productId = product.id;
    const variant = product.variants.find((v) => v.sku === `SYN-B-${key}`)!;
    // Capture this page's write; never read or replace the operator's clipboard.
    const writes: string[] = [];
    await page.exposeFunction("recordFixtureCopy", (text: string) => {
      writes.push(text);
    });
    await page.addInitScript(() =>
      Object.defineProperty(navigator, "clipboard", {
        value: {
          writeText: (text: string) =>
            (
              window as unknown as {
                recordFixtureCopy(text: string): Promise<void>;
              }
            ).recordFixtureCopy(text),
        },
      }),
    );
    await page.goto(
      `${shop}/shop/${slug}?texture=Straight&utm_source=fixture-referrer#fixture-fragment`,
    );
    await expect(
      page.getByRole("radio", { name: /Texture: Straight/ }),
    ).toBeChecked();
    await page.getByRole("radio", { name: new RegExp(variant.sku) }).check();
    const checkCurly = async (viewer: Page) => {
      await expect(
        viewer.getByRole("radio", { name: new RegExp(variant.sku) }),
      ).toBeChecked();
      await expect(
        viewer.getByRole("img", { name: /illustrative photo.*Curly/i }),
      ).toHaveAttribute("src", "/photos/catalogue/curly.webp");
      const summary = viewer.locator(".record").filter({
        has: viewer.getByRole("heading", { name: "Selected option" }),
      });
      await expect(summary).toContainText("Length: 18 in");
      await expect(summary).toContainText("KSh 48.50");
      await expect(
        summary.getByRole("link", { name: "Pickup & delivery guidance" }),
      ).toHaveAttribute("href", "/guide#fulfilment");
    };
    await checkCurly(page);
    await page.getByRole("button", { name: "Copy product link" }).click();
    await expect(page.getByRole("status")).toContainText("Product link copied");
    const href = writes[0]!,
      url = new URL(href);
    expect(url.origin).toBe(new URL(shop).origin);
    expect(url.pathname).toBe(`/shop/${slug}`);
    expect([...url.searchParams.keys()].sort()).toEqual(["v", "variant"]);
    expect(url.searchParams.get("variant")).toBe(variant.id);
    expect(url.hash).toBe("");
    await page.getByRole("button", { name: "Copy enquiry" }).click();
    await expect(page.getByRole("status")).toContainText("Enquiry text copied");
    for (const text of [
      name,
      "Texture: Curly",
      "Length: 18 in",
      variant.sku,
      href,
    ])
      expect(writes[1]).toContain(text);
    expect(writes[1]).not.toMatch(/fixture-referrer|fixture-fragment|wa\.me/);
    await page.goto(`${shop}/shop?q=${variant.sku}&texture=Curly`);
    const card = page.getByRole("link").filter({
      has: page.getByRole("heading", { name, exact: true }),
    });
    await expect(card).toContainText(`SKU: ${variant.sku}`);
    await expect(card).toContainText("KSh 48.50");
    await card.click();
    await expect(page).toHaveURL(href);
    await checkCurly(page);
    await page.getByRole("button", { name: "Add to cart" }).click();
    const line = page.getByRole("article").filter({ hasText: variant.sku });
    await expect(line).toContainText("Length: 18 in");
    await expect(line).toContainText("KSh 48.50 each");
    await recipient.goto(href);
    await checkCurly(recipient);
    await db.productVariant.update({
      where: { id: variant.id },
      data: { price: "55.00" },
    });
    await recipient.reload();
    await expect(recipient.getByRole("status")).toContainText(
      "shared option has changed",
    );
    await expect(
      recipient.locator('input[name="variantId"]:checked'),
    ).toHaveCount(0);
    await expect(
      recipient.getByRole("button", { name: "Add to cart" }),
    ).toBeDisabled();
    await db.productVariant.update({
      where: { id: variant.id },
      data: { active: false },
    });
    await recipient.reload();
    await expect(recipient.getByRole("status")).toContainText(
      "no longer available",
    );
    await expect(
      recipient.locator('input[name="variantId"]:checked'),
    ).toHaveCount(0);
  } finally {
    await recipient.close();
    if (productId)
      await db.product.update({
        where: { id: productId },
        data: { published: false, archived: true },
      });
    await db.$disconnect();
  }
});

test("the texture rail, art and catalogue fit small viewports", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 840 });
    for (const path of [
      "/",
      "/shop?texture=Yaki",
      "/shop/sample-yaki-bundle",
    ]) {
      await page.goto(`${shop}${path}`);
      await expect(page.locator("main h1")).toBeVisible();
      await expect(page.locator("main img").first()).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      await checkMedia(page);
    }
  }
});

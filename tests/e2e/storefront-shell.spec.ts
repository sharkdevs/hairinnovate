import { expect, test, type Locator, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { postMovement } from "../../apps/api/src/inventory/ledger";

const shop = process.env.STOREFRONT_URL ?? "http://127.0.0.1:3100";
const reviewWidths = [320, 390, 570, 768, 1024, 1366, 1440];
const slides = [
  {
    title: "Straight, curls or waves: find your texture.",
    cta: "Explore the catalogue",
    href: "/shop",
  },
  {
    title: "Long waves, chosen by length.",
    cta: "Shop Wave",
    href: "/shop?texture=Wave",
  },
  {
    title: "Fittings and wig care, by request.",
    cta: "Request a service",
    href: "/services",
  },
];

async function overflow(page: Page) {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
}

async function box(locator: Locator) {
  const rect = await locator.boundingBox();
  expect(rect).not.toBeNull();
  return rect!;
}

test("@a11y the campaign is a manual, keyboard-operable carousel that never jumps", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(shop);
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    const carousel = page.getByRole("region", { name: "Featured campaigns" });
    const next = carousel.getByRole("button", { name: "Next banner" });
    const previous = carousel.getByRole("button", { name: "Previous banner" });
    const height = (await box(carousel)).height;
    const expectSlide = async (i: number) => {
      const slide = slides[i]!;
      // Only the active slide is exposed; the others stay out of focus and the accessibility tree.
      await expect(carousel.getByRole("heading", { level: 2 })).toHaveText(
        slide.title,
      );
      await expect(carousel.getByRole("link")).toHaveCount(1);
      await expect(
        carousel.getByRole("link", { name: slide.cta }),
      ).toHaveAttribute("href", slide.href);
      for (const [j, other] of slides.entries()) {
        const dot = carousel.getByRole("button", {
          name: `Show banner ${j + 1}: ${other.title}`,
        });
        if (j === i) await expect(dot).toHaveAttribute("aria-current", "true");
        else await expect(dot).not.toHaveAttribute("aria-current");
      }
      await expect(carousel.locator("[aria-live]")).toHaveText(
        `Banner ${i + 1} of 3: ${slide.title}`,
      );
      expect((await box(carousel)).height).toBe(height);
      const active = carousel.locator(".campaign-slide[data-active]");
      const photo = active.locator("img");
      await expect
        .poll(() =>
          photo.evaluate(
            (img: HTMLImageElement) => img.complete && img.naturalWidth > 0,
          ),
        )
        .toBe(true);
      const art = await photo.evaluate((img: HTMLImageElement) => ({
        src: img.currentSrc,
        natural: img.naturalWidth / img.naturalHeight,
        shown: img.clientWidth / img.clientHeight,
      }));
      expect(art.src).toMatch(width < 640 ? /-phone\.webp$/ : /-wide/);
      expect(Math.abs(art.shown - art.natural)).toBeLessThan(0.02);
      const copy = await box(active.locator(".campaign-copy"));
      const frame = await box(active);
      expect(copy.x).toBeGreaterThanOrEqual(frame.x);
      expect(copy.x + copy.width).toBeLessThanOrEqual(frame.x + frame.width);
      expect(copy.y + copy.height).toBeLessThanOrEqual(
        frame.y + frame.height + 1,
      );
    };
    await expectSlide(0);
    await next.focus();
    await page.keyboard.press("Enter");
    await expectSlide(1);
    await page.keyboard.press("Space");
    await expectSlide(2);
    await page.keyboard.press("Enter");
    await expectSlide(0);
    await previous.click();
    await expectSlide(2);
    await carousel
      .getByRole("button", { name: `Show banner 2: ${slides[1]!.title}` })
      .click();
    await expectSlide(1);
    expect(await overflow(page)).toBe(0);
  }
});

test("@a11y the shop header keeps search, menu and focus usable on phone and desktop", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(shop);
  const header = page.getByRole("banner");
  const menu = header.getByRole("button", { name: "Menu" });
  const finder = header.getByRole("button", { name: "Product finder" });
  const navigation = header.getByRole("navigation", {
    name: "Main navigation",
  });
  const query = header.getByLabel("Search catalogue");
  await expect(menu).toBeHidden();
  await expect(finder).toBeHidden();
  for (const name of ["Shop", "Curly", "Straight", "Wave", "Yaki", "Services"])
    await expect(
      navigation.getByRole("link", { name, exact: true }),
    ).toBeVisible();
  await expect(
    header.getByRole("link", { name: "Track an order" }),
  ).toHaveAttribute("href", "/track");
  await query.fill("Sample Curl");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`${shop}/shop?q=Sample+Curl`);
  await expect(page.getByLabel("Search products")).toHaveValue("Sample Curl");
  await expect(
    page.getByRole("link").filter({
      has: page.getByRole("heading", { name: "Sample Curl Halo" }),
    }),
  ).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(shop);
  await expect(navigation).toBeHidden();
  await expect(query).toBeHidden();
  await finder.click();
  await expect(finder).toHaveAttribute("aria-expanded", "true");
  await expect(query).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(finder).toHaveAttribute("aria-expanded", "false");
  await expect(finder).toBeFocused();
  await expect(query).toBeHidden();
  await finder.click();
  await expect(query).toBeFocused();
  await page.keyboard.type("Sample Yaki");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`${shop}/shop?q=Sample+Yaki`);
  await expect(query).toBeHidden();

  await page.goto(shop);
  await menu.click();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await expect(
    navigation.getByRole("link", { name: "Showrooms" }),
  ).toBeVisible();
  expect(
    (await new AxeBuilder({ page }).include("header").analyze()).violations,
  ).toEqual([]);
  expect(await overflow(page)).toBe(0);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await expect(menu).toBeFocused();
  await expect(navigation).toBeHidden();
  await menu.click();
  await navigation.getByRole("link", { name: "Services", exact: true }).click();
  await expect(page).toHaveURL(`${shop}/services`);
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await expect(navigation).toBeHidden();

  // Reverse keyboard travel must never leave a focused product under the sticky phone header.
  await page.goto(shop);
  const shelf = page.getByRole("region", { name: "Shop the edit" });
  const first = shelf.locator(".product-link").first();
  await expect(first).toBeVisible();
  await page.getByRole("contentinfo").getByRole("link").first().focus();
  // The home guides sit between the shelf and the footer, so reverse travel crosses them first.
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press("Shift+Tab");
    const sticky = await box(page.locator(".shop-header"));
    const focused = await page.evaluate(() => {
      const el = document.activeElement!;
      return {
        inShelf: !!el.closest(".edit-shelf"),
        top: el.getBoundingClientRect().top,
      };
    });
    if (!focused.inShelf) continue;
    expect(focused.top).toBeGreaterThanOrEqual(sticky.y + sticky.height);
    if (await first.evaluate((el) => el === document.activeElement)) break;
  }
  await expect(first).toBeFocused();
});

test("texture shortcuts and key pages fit every review width without hidden tags", async ({
  page,
}, testInfo) => {
  test.setTimeout(240000);
  assertTestEnvironment(process.env);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const widths =
    testInfo.project.name === "mobile" ? [320, 390, 570] : reviewWidths;
  // Catalogues can publish long texture names; the rail and header must still fit.
  const db = new PrismaClient();
  const key = randomUUID();
  const longTexture = `Synthetic-unbroken-texture-name-${key}`;
  const slug = `long-texture-${key}`;
  const standard = ["All textures", "Curly", "Straight", "Wave", "Yaki"];
  try {
    const { id: categoryId } = await db.category.findUniqueOrThrow({
      where: { slug: "wigs" },
    });
    await db.product.create({
      data: {
        categoryId,
        slug,
        name: `Synthetic long texture ${key}`,
        description: "Isolated browser fixture.",
        published: true,
        variants: {
          create: [
            {
              sku: `SYN-LONG-${key}`,
              attributes: { Texture: longTexture },
              // An invented five-digit price: the widest amount a two-up card must hold whole.
              price: "48750.00",
            },
          ],
        },
      },
    });
    for (const width of widths) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(shop);
      const shortcuts = page.getByRole("navigation", {
        name: "Shop by texture",
      });
      const links = shortcuts.getByRole("link");
      await expect(
        shortcuts.getByRole("link", { name: longTexture }),
      ).toBeVisible();
      const names = await links.allTextContents();
      expect(names.slice(0, 5)).toEqual(standard);
      for (const [i, link] of (await links.all()).entries()) {
        await link.scrollIntoViewIfNeeded();
        const rect = await box(link);
        expect(rect.x).toBeGreaterThanOrEqual(0);
        expect(rect.x + rect.width).toBeLessThanOrEqual(width);
        expect(rect.height).toBeGreaterThanOrEqual(44);
        // Every capsule label stays inside its link; the standard names also stay on one line.
        const label = await link.locator(".texture-name").evaluate((el) => {
          const lines = new Set(
            [...el.childNodes]
              .filter((node) => node.nodeType === Node.TEXT_NODE)
              .flatMap((node) => {
                const range = document.createRange();
                range.selectNodeContents(node);
                return [...range.getClientRects()];
              })
              .map((r) => Math.round(r.top)),
          );
          const own = el.getBoundingClientRect();
          const parent = el.parentElement!.getBoundingClientRect();
          return {
            lines: lines.size,
            inside:
              own.left >= parent.left - 1 && own.right <= parent.right + 1,
            clipped: el.scrollWidth > el.clientWidth + 1,
          };
        });
        expect(label).toMatchObject({ inside: true, clipped: false });
        if (standard.includes(names[i]!)) expect(label.lines).toBe(1);
        const photo = link.locator("img");
        if (await photo.count())
          await expect
            .poll(() =>
              photo.evaluate(
                (img: HTMLImageElement) => img.complete && img.naturalWidth > 0,
              ),
            )
            .toBe(true);
        else await expect(link.locator(".texture-initial")).toBeVisible();
      }
      for (const path of [
        "/",
        "/shop",
        "/shop/sample-curl-halo",
        "/cart",
        "/services",
        "/contact",
        "/guide",
        "/about",
        "/track",
      ]) {
        if (path !== "/") await page.goto(`${shop}${path}`);
        // Measure the streamed page itself, not its loading notice.
        await expect(page.locator("main h1")).toBeVisible();
        expect(await overflow(page), `${path} at ${width}px`).toBe(0);
        await expect(page.getByText(/illustrative image/i)).toHaveCount(0);
        await expect(page.getByText(/texture illustration/i)).toHaveCount(0);
      }
      const menu = page.getByRole("button", { name: "Menu" });
      if (await menu.isVisible()) await menu.click();
      expect(await overflow(page), `open menu at ${width}px`).toBe(0);
      // A classic 15px scrollbar: media queries still see the viewport, the page gets 15px less.
      await page.goto(
        `${shop}/shop?texture=${encodeURIComponent(longTexture)}`,
      );
      const card = page.locator(".product-link", {
        hasText: `Synthetic long texture ${key}`,
      });
      await expect(card.locator(".card-meta .money")).toBeVisible();
      await page.addStyleTag({ content: "html { padding-inline-end: 15px; }" });
      await page.evaluate(async () => {
        await document.fonts.ready;
      });
      const fit = await card.evaluate((link) => {
        const own = link.getBoundingClientRect();
        const price = link.querySelector(".card-meta .money")!;
        const parts = [".product-plate", ".card-meta .money"].map((s) =>
          link.querySelector(s)!.getBoundingClientRect(),
        );
        return {
          price: price.textContent,
          // One rect per text node; distinct tops count the rendered lines.
          lines: new Set(
            [...price.getClientRects()].map((r) => Math.round(r.top)),
          ).size,
          inside: parts.every(
            (r) => r.left >= own.left - 0.5 && r.right <= own.right + 0.5,
          ),
        };
      });
      expect(fit, `five-digit card at ${width}px`).toEqual({
        price: "KSh 48,750.00",
        lines: 1,
        inside: true,
      });
    }
  } finally {
    await db.product.updateMany({
      where: { slug },
      data: { published: false, archived: true },
    });
    await db.$disconnect();
  }
  await page.setViewportSize({ width: 390, height: 900 });
  await page.goto(shop);
  const yaki = page
    .getByRole("navigation", { name: "Shop by texture" })
    .getByRole("link", { name: "Yaki", exact: true });
  await yaki.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(`${shop}/?texture=Yaki`);
  await expect(yaki).toHaveAttribute("aria-current", "page");
  await expect(
    page.getByRole("region", { name: "Shop the edit" }).getByRole("heading", {
      level: 2,
    }),
  ).toHaveText("Yaki selection");
});

test("catalogue photos prefer genuine media and fall back to the assortment photo, or the plain mark for a non-hair item", async ({
  page,
}) => {
  test.setTimeout(120000);
  assertTestEnvironment(process.env);
  const db = new PrismaClient();
  const key = randomUUID();
  const host = "https://images.synthetic.test";
  const fixtures = [
    {
      slug: `photo-genuine-${key}`,
      sku: `SYN-PHOTO-0-${key}`,
      url: `${host}/genuine-${key}.png`,
      expected: {
        src: `${host}/genuine-${key}.png`,
        alt: "Synthetic stylist photo" as string | RegExp,
      },
    },
    {
      slug: `photo-broken-${key}`,
      sku: `SYN-PHOTO-1-${key}`,
      url: `${host}/broken-${key}.png`,
      expected: {
        src: "/photos/catalogue/assortment.webp",
        alt: /four hair bundles; not a photograph of this product/,
      },
    },
    {
      slug: `photo-none-${key}`,
      sku: `SYN-PHOTO-2-${key}`,
      url: undefined,
      expected: {
        src: "/photos/catalogue/assortment.webp",
        alt: /four hair bundles; not a photograph of this product/,
      },
    },
    // A styling tool with no photo and no texture must not borrow a picture of hair.
    {
      slug: `photo-tool-${key}`,
      sku: `SYN-PHOTO-3-${key}`,
      url: undefined,
      tool: true,
      expected: { src: null, alt: "No photograph of this item yet" },
    },
  ];
  const toolCategory = `synthetic-tools-${key}`;
  const pixel = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  await page.route(`${host}/**`, (route) =>
    route.request().url().includes("/genuine-")
      ? route.fulfill({ contentType: "image/png", body: pixel })
      : route.abort(),
  );
  try {
    await db.$transaction(
      async (tx) => {
        const { id: categoryId } = await tx.category.findUniqueOrThrow({
          where: { slug: "wigs" },
        });
        const { id: locationId } = await tx.location.findUniqueOrThrow({
          where: { code: process.env.PILOT_LOCATION_CODE || "NBO-SHOP" },
        });
        const { id: toolsId } = await tx.category.create({
          data: { slug: toolCategory, name: `Synthetic tools ${key}` },
        });
        for (const [i, fixture] of fixtures.entries()) {
          const product = await tx.product.create({
            data: {
              categoryId: "tool" in fixture ? toolsId : categoryId,
              slug: fixture.slug,
              name: `Synthetic photo fixture ${i} ${key}`,
              description: "Isolated browser fixture.",
              published: true,
              ...(fixture.url
                ? {
                    media: {
                      create: [
                        {
                          url: fixture.url,
                          alt: "Synthetic stylist photo",
                          position: 0,
                        },
                      ],
                    },
                  }
                : {}),
              variants: {
                create: [
                  {
                    sku: fixture.sku,
                    attributes:
                      "tool" in fixture
                        ? { Plug: "UK three-pin" }
                        : { Length: "12 in" },
                    price: "40.00",
                  },
                ],
              },
            },
            select: { variants: { select: { id: true } } },
          });
          await postMovement(tx, {
            locationId,
            variantId: product.variants[0]!.id,
            quantityDelta: 1,
            type: "OPENING",
            referenceId: product.variants[0]!.id,
            reason: "Synthetic photo fixture",
          });
        }
      },
      { timeout: 30000 },
    );
    const expectPhoto = async (
      plate: Locator,
      expected: { src: string | null; alt: string | RegExp },
    ) => {
      const photo = plate.locator("img");
      if (expected.src === null) {
        // No stand-in picture at all: a labelled, picture-free tile.
        await expect(plate).toHaveAttribute("role", "img");
        await expect(plate).toHaveAttribute("aria-label", expected.alt);
        await expect(photo).toHaveCount(0);
        return;
      }
      await expect(photo).toHaveAttribute("src", expected.src);
      await expect(photo).toHaveAttribute("alt", expected.alt);
      await expect
        .poll(() =>
          photo.evaluate(
            (img: HTMLImageElement) => img.complete && img.naturalWidth > 0,
          ),
        )
        .toBe(true);
    };
    for (const { slug, sku, expected } of fixtures) {
      await page.goto(`${shop}/shop?q=${sku}`);
      const card = page.getByRole("link").filter({ hasText: sku });
      await expectPhoto(card.locator(".product-plate"), expected);
      await card.click();
      await expect(page).toHaveURL(new RegExp(`/shop/${slug}`));
      await expectPhoto(
        page.getByRole("main").locator(".product-detail .product-plate"),
        expected,
      );
    }
  } finally {
    await db.product.updateMany({
      where: { slug: { in: fixtures.map(({ slug }) => slug) } },
      data: { published: false, archived: true },
    });
    await db.category.updateMany({
      where: { slug: toolCategory },
      data: { archived: true },
    });
    await db.$disconnect();
  }
});

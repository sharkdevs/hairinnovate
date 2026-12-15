import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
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

test("@smoke @a11y a texture edit changes the featured style and matching shelf through checkout entry", async ({
  page,
  request,
}) => {
  test.setTimeout(120000);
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
  await page.goto(shop);
  const chooser = page.getByRole("navigation", { name: "Shop by texture" });
  const feature = page.getByRole("region", { name: "Featured style" });
  const shelf = page.getByRole("region", { name: "Shop the edit" });
  await expect(
    shelf.locator('a[href*="/shop/sample-studio-wig"]'),
  ).toBeVisible();
  await expect(
    shelf.locator('a[href*="/shop/sample-curl-halo"]'),
  ).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await chooser.getByRole("link", { name: "Straight", exact: true }).click();
  await expect(feature.getByRole("heading", { level: 1 })).toHaveText(
    "A clean line.",
  );
  await expect(
    feature.locator('a[href*="/shop/sample-straight-bob"]'),
  ).toContainText("KSh");
  await chooser.getByRole("link", { name: "Curly", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(
    chooser.getByRole("link", { name: "Curly", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(feature.getByRole("heading", { level: 1 })).toHaveText(
    "Full circle.",
  );
  await expect(
    feature.locator('a[href*="/shop/sample-curl-halo"]'),
  ).toContainText(price);
  await expect(
    shelf.locator('a[href*="/shop/sample-straight-bob"]'),
  ).toHaveCount(0);
  await checkMedia(page);
  const product = shelf.locator('a[href*="/shop/sample-curl-halo"]');
  await expect(product).toContainText(price);
  await expect(product).toContainText(`${option!.available} available`);
  await product.click();
  await expect(
    page.getByRole("radio", { name: /Texture: Curly/ }),
  ).toBeChecked();
  await checkMedia(page);
  await page.getByRole("button", { name: "Add to bag" }).click();
  await expect(
    page.getByRole("heading", { name: "Shopping bag" }),
  ).toBeVisible();
  await expect(page.getByLabel(`Quantity for ${option!.sku}`)).toHaveValue("1");
  await page.getByRole("link", { name: "Continue to checkout" }).click();
  await expect(page.getByRole("heading", { name: "Checkout" })).toBeVisible();
  await expect(page.getByLabel("Full name")).toBeVisible();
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

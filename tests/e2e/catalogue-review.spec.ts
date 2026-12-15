import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { importLeads } from "../../prisma/import-research";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { takeStaffLoginSlot } from "./staff-login-window";

const erp = process.env.ERP_URL ?? "http://127.0.0.1:3101";
const api = process.env.API_BASE_URL ?? "http://127.0.0.1:4100/api/v1";

async function signIn(page: Page) {
  await page.goto(`${erp}/login`);
  await page.getByLabel("Email address").fill("manager@example.test");
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.SEED_PASSWORD!);
  await takeStaffLoginSlot();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(`${erp}/`);
}

test("a manager corrects a multi-option product without losing edits or publishing inactive options", async ({
  page,
  request,
}) => {
  test.setTimeout(180000);
  assertTestEnvironment(process.env);
  const key = randomUUID().slice(0, 10);
  const slug = `correction-${key}`,
    name = `Synthetic piece ${key}`;
  const db = new PrismaClient();
  try {
    await signIn(page);
    await page.goto(`${erp}/catalogue/new`);
    await page.getByLabel("Product name").fill(name);
    await page.getByLabel("URL slug").fill(slug);
    await page
      .getByLabel("Description", { exact: true })
      .fill("Synthetic copy");
    const [categoryId] = await page
      .getByLabel("Product category")
      .selectOption({ label: "Wigs" });
    const published = page.getByLabel("Published in the storefront");
    await published.check();
    await page.getByRole("button", { name: "Add a variant" }).click();
    const first = page.getByRole("group", { name: "Option 1" });
    const second = page.getByRole("group", { name: "Option 2" });
    await first.getByLabel("SKU").fill(`LATER-${key}`);
    await first.getByLabel("Retail price").fill("0");
    await first.getByLabel("Active option").uncheck();
    await first.getByLabel("Attributes").fill("Length: 12 in");
    await second.getByLabel("SKU").fill("SYN-WIG-01");
    await second.getByLabel("Barcode").fill(`BAR-${key}`);
    await second.getByLabel("Retail price").fill("0");
    await second.getByLabel("Attributes").fill("Length 18 in");
    await page.getByRole("button", { name: "Add an image" }).click();
    const url = page.getByLabel("Image URL"),
      alt = page.getByLabel("Alternative text");
    await url.fill("http://example.test/studio.jpg");
    await alt.fill("   ");
    const save = page.getByRole("button", { name: "Create product" });
    const reject = async (message: RegExp) => {
      await save.press("Enter");
      const error = page.locator("form").getByRole("alert");
      await expect(error).toContainText(message);
      await expect(error).toBeFocused();
      await expect(error).toBeInViewport();
      await expect(page.getByLabel("Product name")).toHaveValue(name);
      await expect(page.getByLabel("URL slug")).toHaveValue(slug);
      await expect(page.getByLabel("Description", { exact: true })).toHaveValue(
        "Synthetic copy",
      );
      await expect(page.getByLabel("Product category")).toHaveValue(
        categoryId!,
      );
      await expect(published).toBeChecked();
      await expect(first.getByLabel("SKU")).toHaveValue(`LATER-${key}`);
      await expect(first.getByLabel("Retail price")).toHaveValue("0");
      await expect(first.getByLabel("Active option")).not.toBeChecked();
      await expect(first.getByLabel("Attributes")).toHaveValue("Length: 12 in");
      await expect(second.getByLabel("SKU")).toHaveValue("SYN-WIG-01");
      await expect(second.getByLabel("Barcode")).toHaveValue(`BAR-${key}`);
      await expect(second.getByLabel("Active option")).toBeChecked();
      await page.keyboard.press("Tab");
    };
    await reject(/Option 2.*Name: value/i);
    await expect(second.getByLabel("Attributes")).toBeFocused();
    await expect(second.getByLabel("Attributes")).toHaveValue("Length 18 in");
    await second.getByLabel("Attributes").fill("Length: 18 in");
    await reject(/Option 2.*positive/i);
    await expect(second.getByLabel("Retail price")).toBeFocused();
    await second.getByLabel("Retail price").fill("48.25");
    await reject(/Image 1.*HTTPS/i);
    await expect(url).toBeFocused();
    await expect(url).toHaveValue("http://example.test/studio.jpg");
    await url.fill("https://example.test/studio.jpg");
    await reject(/Image 1.*alternative text/i);
    await expect(alt).toBeFocused();
    await alt.fill("Long studio piece");
    await reject(/conflict/i);
    await expect(url).toHaveValue("https://example.test/studio.jpg");
    await expect(alt).toHaveValue("Long studio piece");
    await expect(second.getByLabel("Retail price")).toHaveValue("48.25");
    await expect(second.getByLabel("Attributes")).toHaveValue("Length: 18 in");
    expect(await db.product.count({ where: { slug } })).toBe(0);
    await second.getByLabel("SKU").fill(`READY-${key}`);
    await save.click();
    await expect(page).toHaveURL(`${erp}/catalogue`);
    const saved = await db.product.findUniqueOrThrow({
      where: { slug },
      include: { variants: { orderBy: { sku: "asc" } }, media: true },
    });
    expect(saved).toMatchObject({
      name,
      categoryId,
      description: "Synthetic copy",
      published: true,
      variants: [
        { sku: `LATER-${key}`, active: false, attributes: { Length: "12 in" } },
        {
          sku: `READY-${key}`,
          barcode: `BAR-${key}`,
          active: true,
          attributes: { Length: "18 in" },
        },
      ],
      media: [
        { url: "https://example.test/studio.jpg", alt: "Long studio piece" },
      ],
    });
    const response = await request.get(`${api}/store/products/${slug}`);
    expect(response.status()).toBe(200);
    expect((await response.json()).variants).toMatchObject([
      { sku: `READY-${key}`, price: "48.25", attributes: { Length: "18 in" } },
    ]);
  } finally {
    await db.product.updateMany({
      where: { slug },
      data: { published: false, archived: true },
    });
    await db.$disconnect();
  }
});

test("manager reviews private evidence and publishes only the confirmed SKU", async ({
  page,
  request,
}) => {
  test.setTimeout(180000);
  assertTestEnvironment(process.env);
  const key = randomUUID().slice(0, 10);
  const slug = `confirmed-${key}`,
    sku = `CONFIRMED-${key}`;
  const evidence = {
    priceConfidence: "Unconfirmed estimate",
    sourceUrl: `https://example.test/research/${key}`,
  };
  const db = new PrismaClient();
  try {
    await importLeads(
      db,
      [
        {
          ...evidence,
          slug: `piece-${key}`,
          name: `Observed piece ${key}`,
          category: "synthetic-review",
          attributes: { Texture: "Private observation" },
        },
      ],
      [
        {
          ...evidence,
          slug: `service-${key}`,
          name: `Observed service ${key}`,
        },
      ],
    );
    await signIn(page);
    await page.goto(`${erp}/catalogue`);
    await page.getByRole("link", { name: "Research review" }).click();
    await page.getByLabel("Search research").fill(key);
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`research\\?q=${key}`));
    await expect(
      page
        .getByRole("article")
        .filter({ hasText: `Observed service ${key}` })
        .getByRole("link", { name: "Service setup" }),
    ).toHaveAttribute("href", "/services/types");
    const product = page
      .getByRole("article")
      .filter({ hasText: `Observed piece ${key}` });
    await expect(product).toContainText("Private observation");
    await expect(product).toContainText(evidence.priceConfidence);
    await expect(product).toContainText(evidence.sourceUrl);
    await expect(product.locator('a[href^="https:"]')).toHaveCount(0);
    await product.getByRole("link", { name: "Review draft" }).click();
    await expect(
      page.getByLabel("Published in the storefront"),
    ).not.toBeChecked();
    await expect(page.getByLabel("Retail price")).toHaveValue("");
    await page.getByLabel("Product name").fill(`Studio piece ${key}`);
    await page.getByLabel("URL slug").fill(slug);
    await page
      .getByLabel("Description", { exact: true })
      .fill("Confirmed synthetic copy");
    await page.getByLabel("SKU", { exact: true }).fill(sku);
    await page.getByLabel("Retail price").fill("48.25");
    await page.getByLabel("Published in the storefront").check();
    await page.getByRole("button", { name: "Save product" }).click();
    await expect(page).toHaveURL(`${erp}/catalogue`);
    const response = await request.get(`${api}/store/products/${slug}`);
    expect(response.status()).toBe(200);
    const item = await response.json();
    expect(item.variants).toMatchObject([
      { sku, price: "48.25", available: 0, attributes: {} },
    ]);
    expect(JSON.stringify(item)).not.toMatch(
      /Observed|research|estimate|example\.test|Private observation/i,
    );
  } finally {
    await db.product.updateMany({
      where: { slug },
      data: { published: false },
    });
    await db.$disconnect();
  }
});

import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { importLeads } from "../../prisma/import-research";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { takeStaffLoginSlot } from "./staff-login-window";

const erp = process.env.ERP_URL ?? "http://127.0.0.1:3101";
const shop = process.env.STOREFRONT_URL ?? "http://127.0.0.1:3100";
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

test("shoppers can recover their search after a manager renames and archives a category", async ({
  page,
  request,
}) => {
  test.setTimeout(180000);
  assertTestEnvironment(process.env);
  const db = new PrismaClient();
  const key = randomUUID().slice(0, 10);
  const original = `collection-${key}`,
    renamed = `edit-${key}`;
  const slug = `piece-${key}`,
    name = `Synthetic piece ${key}`;
  const q = `SYN-${key}`,
    texture = `Soft wave ${key}`;
  const filters = new URLSearchParams({ q, texture });
  const browse = `${shop}/shop?${filters}`;
  const category = page.getByRole("combobox", {
    name: "Category",
    exact: true,
  });
  const piece = page.getByRole("heading", { name });
  const clear = page.getByRole("link", { name: "clear the category filter" });
  const unavailable = async (value: string) => {
    await page.goto(
      `${browse}&category=${encodeURIComponent(value)}${value === original ? "&page=3" : ""}`,
    );
    await expect(page.getByText("This category is unavailable")).toBeVisible();
    await expect(category).toHaveAccessibleDescription(
      /category is unavailable/i,
    );
    await expect(category.locator("option:checked")).toHaveText(
      "Category unavailable",
    );
    await expect(page.getByLabel("Search products")).toHaveValue(q);
    await expect(page.getByLabel("Texture", { exact: true })).toHaveValue(
      texture,
    );
    await expect(
      page.getByRole("navigation", { name: "Product pages" }),
    ).toHaveCount(0);
    await expect(piece).toHaveCount(0);
    await expect(clear).toHaveAttribute("href", `/shop?${filters}`);
  };
  try {
    const { categoryId } = await db.product.create({
      data: {
        slug,
        name,
        description: "Synthetic category lifecycle",
        published: true,
        category: { create: { slug: original, name: `AA original ${key}` } },
        variants: {
          create: { sku: q, price: "27.50", attributes: { Texture: texture } },
        },
      },
    });
    await page.goto(`${browse}&category=${original}`);
    await expect(category).toHaveValue(original);
    await expect(piece).toBeVisible();
    await page.getByLabel("Search products").fill(`missing-${key}`);
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page.getByText("No matching products")).toBeVisible();
    await expect(category).toHaveValue(original);
    await expect(clear).toHaveCount(0);

    await signIn(page);
    await page.goto(`${erp}/catalogue/categories`);
    const details = page.locator("details").filter({ hasText: key });
    await details.locator("summary").click();
    await details.getByLabel("Category name").fill(`AA renamed ${key}`);
    await details.getByLabel("Category slug").fill(renamed);
    await details.getByRole("button", { name: "Save category" }).click();
    await expect(details.locator("summary")).toHaveText(`AA renamed ${key}`);

    await unavailable(original);
    await category.selectOption({ label: `AA renamed ${key}` });
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(piece).toBeVisible();
    await expect(category).toHaveValue(renamed);
    await unavailable("bad/slug");
    await clear.press("Enter");
    await expect(page).toHaveURL(browse);
    await expect(piece).toBeVisible();

    await page.goto(`${erp}/catalogue/categories`);
    await details.locator("summary").click();
    await details.getByLabel("Archive category").check();
    await details.getByRole("button", { name: "Save category" }).click();
    await expect
      .poll(
        async () =>
          (
            await db.category.findUniqueOrThrow({
              where: { id: categoryId },
            })
          ).archived,
      )
      .toBe(true);
    await unavailable(renamed);
    await expect(
      category.getByRole("option", { name: `AA renamed ${key}` }),
    ).toHaveCount(0);
    await clear.click();
    await expect(page).toHaveURL(browse);
    await expect(page.getByText("No matching products")).toBeVisible();
    await expect(piece).toHaveCount(0);
    expect((await request.get(`${api}/store/products/${slug}`)).status()).toBe(
      404,
    );
  } finally {
    await db.product.updateMany({
      where: { slug },
      data: { published: false, archived: true },
    });
    await db.category.updateMany({
      where: { slug: { in: [original, renamed] } },
      data: { archived: true },
    });
    await db.$disconnect();
  }
});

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
    const search = page.getByLabel("Search catalogue");
    await search.fill(`LATER-${key}`);
    await page.getByLabel("Category", { exact: true }).selectOption("wigs");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    const row = page.getByRole("article").filter({ hasText: name });
    await expect(row).toContainText(`LATER-${key}`);
    await expect(row).toContainText("Inactive");
    await expect(row).toContainText("KES 0.00");
    await expect(row).not.toContainText("KES 48.25");
    await page.getByRole("link", { name: "Remove Category: Wigs" }).click();
    await expect(search).toHaveValue(`LATER-${key}`);
    await expect(page.getByLabel("Category", { exact: true })).toHaveValue("");
    await search.fill(name);
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(row).toContainText(`READY-${key}`);
    await expect(row).toContainText("KES 48.25");
    await expect(row).not.toContainText("Inactive");
  } finally {
    await db.product.updateMany({
      where: { slug },
      data: { published: false, archived: true },
    });
    await db.$disconnect();
  }
});

test("an imported catalogue photo survives an unrelated edit unchanged", async ({
  page,
  request,
}) => {
  assertTestEnvironment(process.env);
  const key = randomUUID().slice(0, 10);
  const slug = `imported-photo-${key}`;
  // A well-formed path for a fictitious product; the ERP never fetches it.
  const photo = `/photos/merchant/${randomUUID().replaceAll("-", "").repeat(2)}.webp`;
  const db = new PrismaClient();
  try {
    const { id: categoryId, name: categoryName } =
      await db.category.findUniqueOrThrow({
        where: { slug: "wigs" },
      });
    const { id } = await db.product.create({
      data: {
        categoryId,
        slug,
        name: `Synthetic imported piece ${key}`,
        description: "Synthetic copy",
        published: true,
        media: {
          create: [{ url: photo, alt: "Synthetic photo", position: 0 }],
        },
        variants: {
          create: [
            {
              sku: `SYN-IMP-${key}`,
              attributes: { Length: "14 in" },
              price: "30.00",
            },
          ],
        },
      },
      select: { id: true },
    });
    await signIn(page);
    // Hold the editor's scripts so the server's HTML is showing. Hydration rewrites a textarea's
    // stored text, so those textareas must refuse focus and edits until it has finished.
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const origin = new URL(erp).origin;
    await page.route(
      (url) =>
        url.origin === origin &&
        url.pathname.startsWith("/_next/static/") &&
        url.pathname.endsWith(".js"),
      async (route) => {
        await held;
        await route.continue();
      },
    );
    const description = page.getByLabel("Description", { exact: true });
    const attributes = page.getByLabel("Attributes (one Name: value per line)");
    try {
      await page.goto(`${erp}/catalogue/${id}`, { waitUntil: "commit" });
      await expect(description).toHaveValue("Synthetic copy");
      await expect(attributes).toHaveValue("Length: 14 in");
      for (const field of [description, attributes]) {
        await expect(field).not.toBeEditable();
        await field.focus();
        await expect(field).not.toBeFocused();
        await page.keyboard.press("ControlOrMeta+A");
        await page.keyboard.insertText("Typed too early");
      }
      await expect(description).toHaveValue("Synthetic copy");
      await expect(attributes).toHaveValue("Length: 14 in");
      // A save before hydration submits each stored field once, unchanged.
      const early = await page
        .locator("form")
        .filter({ has: description })
        .evaluate((form: HTMLFormElement) => {
          const data = new FormData(form);
          return [data.getAll("description"), data.getAll("attributes-0")];
        });
      expect(early).toEqual([["Synthetic copy"], ["Length: 14 in"]]);
    } finally {
      release();
      await page.unrouteAll({ behavior: "wait" });
    }
    await expect(description).toBeEditable();
    await expect(description).not.toHaveAttribute("inert");
    await description.focus();
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.insertText("Synthetic copy, corrected");
    await expect(description).toHaveValue("Synthetic copy, corrected");
    const kept = page.getByLabel("Imported catalogue photo");
    await expect(kept).toHaveValue(photo);
    await expect(kept).toHaveAttribute("readonly", "");
    await expect(kept).toHaveAttribute("type", "text");
    await expect(page.getByLabel("Image URL")).toHaveCount(0);
    await page.getByRole("button", { name: "Save product" }).click();
    await expect(page).toHaveURL(`${erp}/catalogue`);
    const saved = await db.product.findUniqueOrThrow({
      where: { id },
      include: { media: true },
    });
    expect(saved.description).toBe("Synthetic copy, corrected");
    expect(saved.media).toMatchObject([
      { url: photo, alt: "Synthetic photo", position: 0 },
    ]);
    const response = await request.get(`${api}/store/products/${slug}`);
    expect(response.status()).toBe(200);
    expect((await response.json()).media).toMatchObject([{ url: photo }]);
    await page.goto(`${erp}/catalogue?q=${key}`);
    await expect(
      page.getByRole("article").filter({ hasText: key }).locator("p"),
    ).toHaveText(`${categoryName} · 1 option`);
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
    // Show all leads is a same-page client navigation; it must reset the lead type as well as the search.
    const research = page.getByLabel("Search research"),
      leadType = page.getByLabel("Lead type");
    await research.fill(`${key}-none`);
    await leadType.selectOption("SERVICE");
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page).toHaveURL(/[?&]kind=SERVICE(&|$)/);
    await expect(
      page.getByText("No research found", { exact: true }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Show all leads" }).click();
    await expect(page).toHaveURL(`${erp}/catalogue/research`);
    await expect(research).toHaveValue("");
    await expect(leadType).toHaveValue("");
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

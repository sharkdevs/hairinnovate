import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { importLeads } from "../../prisma/import-research";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { takeStaffLoginSlot } from "./staff-login-window";

test("manager reviews private evidence and publishes only the confirmed SKU", async ({
  page,
  request,
}) => {
  test.setTimeout(180000);
  assertTestEnvironment(process.env);
  const erp = process.env.ERP_URL ?? "http://127.0.0.1:3101";
  const api = process.env.API_BASE_URL ?? "http://127.0.0.1:4100/api/v1";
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
    await page.goto(`${erp}/login`);
    await page.getByLabel("Email address").fill("manager@example.test");
    await page
      .getByLabel("Password", { exact: true })
      .fill(process.env.SEED_PASSWORD!);
    await takeStaffLoginSlot();
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(`${erp}/`);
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

import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { takeStaffLoginSlot } from "./staff-login-window";

const shop = process.env.STOREFRONT_URL ?? "http://127.0.0.1:3100";
const erp = process.env.ERP_URL ?? "http://127.0.0.1:3101";

test("staff sign-in keeps the photo and action in view in compact landscape", async ({
  page,
}) => {
  await page.setViewportSize({ width: 708, height: 474 });
  await page.goto(`${erp}/login`);
  await page.evaluate(() => document.fonts.ready);
  const submit = page.getByRole("button", { name: "Sign in" });
  await expect(submit).toBeInViewport({ ratio: 1 });
  await expect(page.getByText("Today in Nairobi")).toBeInViewport({ ratio: 1 });
  await expect(page.getByText("From first fitting")).toBeInViewport({
    ratio: 1,
  });
  const photo = page.getByRole("main").locator(":scope > div").filter({
    hasText: "Today in Nairobi",
  });
  await expect(photo).toBeInViewport({ ratio: 1 });
  const frame = await photo.boundingBox();
  const action = await submit.boundingBox();
  expect(frame!.width / 708).toBeCloseTo(0.475, 1);
  expect(frame!.x + frame!.width).toBeLessThan(action!.x);
  expect(action!.height).toBeGreaterThanOrEqual(44);
});

test("@smoke @a11y shopper can search, clear an empty search and inspect real product options", async ({
  page,
}) => {
  await page.goto(`${shop}/shop`);
  const search = page.getByLabel("Search products");
  await search.fill(`missing-${crypto.randomUUID()}`);
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByText("No matching products")).toBeVisible();
  await page.getByRole("link", { name: "Clear filters" }).first().click();
  await page
    .getByRole("link")
    .filter({ hasText: "Sample Studio Wig" })
    .first()
    .click();
  await expect(
    page.getByRole("heading", { name: "Product options" }),
  ).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test("@smoke @a11y staff access requires a valid session and sales cannot manage catalogue", async ({
  page,
}) => {
  test.setTimeout(150000);
  await page.goto(`${erp}/catalogue/new`);
  await expect(page).toHaveURL(/\/login/);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByLabel("Email address").fill("sales@example.test");
  await page
    .getByLabel("Password", { exact: true })
    .fill("not-the-seed-password");
  await takeStaffLoginSlot();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("alert").filter({ hasText: "Sign-in was not accepted" }),
  ).toBeVisible();
  const password = process.env.SEED_PASSWORD;
  expect(
    password,
    "Supply the disposable database's SEED_PASSWORD",
  ).toBeTruthy();
  await page.getByLabel("Email address").fill("sales@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password!);
  await takeStaffLoginSlot();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible({
    timeout: 20000,
  });
  await expect(
    page.getByRole("heading", { name: /^Sales and collections/ }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Channel performance" }),
  ).toHaveCount(0);
  await page.goto(`${erp}/catalogue/new`);
  await expect(
    page.getByRole("heading", { name: "Access restricted" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto(`${erp}/catalogue`);
  await expect(page).toHaveURL(/\/login/);
});

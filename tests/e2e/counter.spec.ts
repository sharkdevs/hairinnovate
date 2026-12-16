import { randomBytes, randomInt, randomUUID } from "node:crypto";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { takeStaffLoginSlot } from "./staff-login-window";

const erp = process.env.ERP_URL ?? "http://127.0.0.1:3101";
const api = process.env.API_BASE_URL ?? "http://127.0.0.1:4100/api/v1";

async function signIn(
  page: Page,
  email: string,
  password: string,
  name = `Demo ${email.split("@")[0]}`,
) {
  await page.goto(`${erp}/login`);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await takeStaffLoginSlot();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await expect(page.locator(".staff-top .account")).toContainText(name);
}
async function signOut(page: Page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
}

async function authorized(
  request: APIRequestContext,
  role: string,
  password: string,
) {
  await takeStaffLoginSlot();
  const login = await request.post(`${api}/auth/login`, {
    data: { email: `${role}@example.test`, password },
  });
  expect(login.status()).toBe(200);
  const { token } = await login.json();
  return async (path: string, method = "POST", data?: object) => {
    const r = await request.fetch(`${api}/${path}`, {
      method,
      data,
      headers: {
        authorization: `Bearer ${token}`,
        "idempotency-key": randomUUID(),
      },
    });
    expect(r.ok(), `${method} ${path}: ${r.status()}`).toBeTruthy();
    return r.status() === 204 ? undefined : r.json();
  };
}
const amount = (page: Page, label: string) =>
  page
    .locator("dl > div")
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator("dd");

test("@smoke a branch receiver, cashier, manager and independent approver reconcile a counter sale", async ({
  page,
  request,
}) => {
  test.setTimeout(240000);
  assertTestEnvironment(process.env);
  const password = process.env.SEED_PASSWORD!;
  const key = randomUUID().slice(0, 8),
    sku = `COUNTER-${key}`;
  const name = `Counter piece ${key}`,
    buyer = `Counter buyer ${key}`;
  const supplier = `Counter supplier ${key}`,
    email = `approver-${key}@example.test`;
  const manager = await authorized(request, "manager", password);
  const { category } = await manager("store/products/sample-studio-wig", "GET");
  const product = await manager("admin/products", "POST", {
    name,
    slug: `counter-${key}`,
    description: "Isolated synthetic register fixture",
    categoryId: category.id,
    published: true,
    variants: [{ sku, price: "50.25" }],
  });
  const variantId: string = product.variants[0].id;
  await manager("admin/procurement/suppliers", "POST", { name: supplier });
  const buyerPhone = `+2547${randomInt(10000000, 99999999)}`;
  const customer = await manager("admin/customers", "POST", {
    name: buyer,
    phone: buyerPhone,
  });
  const base = await manager("admin/trade/base-price-lists", "POST", {
    name: `Counter terms ${key}`,
    currency: "KES",
    items: [{ variantId, price: "39.75", minimumQuantity: 2 }],
  });
  const tier = await manager("admin/trade/price-lists", "POST", {
    priceListId: base.id,
    minimumUnits: 2,
  });
  const account = await manager("admin/trade/accounts", "POST", {
    customerId: customer.id,
    priceListId: tier.id,
    businessName: buyer,
  });
  await manager(`admin/trade/accounts/${account.id}/status`, "PATCH", {
    status: "APPROVED",
  });

  // Only an authorized administrator provisions this separate branch manager.
  const admin = await authorized(request, "admin", password);
  const reviewerPassword = randomBytes(24).toString("base64url");
  const approver = await admin("admin/users", "POST", {
    name: `Counter reviewer ${key}`,
    email,
    password: reviewerPassword,
    role: "manager",
  });
  try {
    await signIn(page, "inventory@example.test", password);
    await page.goto(
      `${erp}/inventory?${new URLSearchParams({ q: sku, supplier })}`,
    );
    await page.getByText("Record goods receipt", { exact: true }).click();
    const receiptForm = page.locator("details").filter({
      has: page.locator("summary", { hasText: "Record goods receipt" }),
    });
    await receiptForm
      .getByLabel("Supplier", { exact: true })
      .selectOption({ label: supplier });
    await receiptForm
      .getByLabel("Receiving location")
      .selectOption({ label: "Demo shop" });
    await receiptForm
      .getByLabel("Variant", { exact: true })
      .selectOption(variantId);
    await expect(receiptForm.getByLabel("Unit cost (optional)")).toHaveCount(0);
    await receiptForm.getByLabel("Delivery reference").fill(`IN-${key}`);
    await receiptForm.getByLabel("Accepted units").fill("4");
    await receiptForm.getByLabel("Damaged units").fill("1");
    await receiptForm.getByRole("button", { name: "Post receipt" }).click();
    await expect(
      page
        .getByRole("row")
        .filter({ hasText: sku })
        .filter({ hasText: "Damaged on receipt" }),
    ).toBeVisible();
    await signOut(page);

    await signIn(page, "cashier@example.test", password);
    await page.goto(`${erp}/pos?q=${sku}`);
    await expect(page.getByLabel("Sale channel")).toHaveCount(0);
    await expect(
      page.getByText("Apply a discount", { exact: true }),
    ).toHaveCount(0);
    await page.getByLabel("Product option").selectOption(variantId);
    await page.getByLabel("Quantity", { exact: true }).fill("2");
    await page
      .getByLabel("Stock location")
      .selectOption({ label: "Demo storeroom" });
    await expect(page.getByText("0 available at this location")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Record sale" }),
    ).toBeDisabled();
    await page
      .getByLabel("Stock location")
      .selectOption({ label: "Demo shop" });
    await expect(page.getByText("4 available at this location")).toBeVisible();
    await expect(amount(page, "Total due")).toHaveText("KES 100.50");
    await expect(amount(page, "Discount")).toHaveText("KES 0.00");
    await page.getByLabel("Cash tender amount (KES)").fill("25.50");
    await expect(amount(page, "Balance after tender")).toHaveText("KES 75.00");
    await page.getByLabel("Cash tender amount (KES)").fill("100.50");
    await expect(amount(page, "Balance after tender")).toHaveText("KES 0.00");
    await page.getByLabel(/I confirm the selected stock/).check();
    await page.getByRole("button", { name: "Record sale" }).click();
    const order = await page.getByRole("heading", { name: /^HI-/ }).innerText();
    const receipt = (await page.locator(".page-heading").innerText()).match(
      /RCT-[a-f0-9]{24}/,
    )?.[0];
    expect(receipt).toBeTruthy();
    for (const reference of [receipt!, order]) {
      await page.goto(`${erp}/orders`);
      await page.getByLabel("Order or receipt reference").fill(reference);
      await page.getByRole("button", { name: "Find reference" }).click();
      await expect(page.locator("tbody tr")).toHaveCount(1);
      await page.getByRole("link", { name: order, exact: true }).click();
      await expect(page.getByRole("heading", { name: order })).toBeVisible();
      await expect(page.getByText("Request a test refund")).toHaveCount(0);
    }
    const orderUrl = page.url();
    await signOut(page);

    await signIn(page, "manager@example.test", password);
    await page.goto(`${erp}/pos?q=${sku}`);
    await page
      .getByLabel("Stock location")
      .selectOption({ label: "Demo shop" });
    await page.getByLabel("Product option").selectOption(variantId);
    await page.getByText("Apply a discount", { exact: true }).click();
    await page.getByLabel("Discount amount (KES)").fill("3.25");
    await expect(amount(page, "Total due")).toHaveText("KES 47.00");
    await page.getByLabel("Sale channel").selectOption("TRADE");
    await page.getByLabel("Search by name or phone").fill(buyerPhone);
    await page.getByRole("button", { name: "Find contacts" }).click();
    await expect(page.getByText(/Showing 1 of 1 matches/)).toBeVisible();
    await page.getByLabel("Approved trade customer").selectOption(customer.id);
    await expect(page.getByText(/No applicable trade quote/)).toBeVisible();
    await page.getByLabel("Quantity", { exact: true }).fill("2");
    await expect(page.getByText(/Approved trade price:/)).toContainText(
      "KES 39.75",
    );
    await expect(amount(page, "Total due")).toHaveText("KES 79.50");
    await expect(amount(page, "Discount")).toHaveText("KES 0.00");
    await page.getByLabel("Cash tender amount (KES)").fill("20");
    await expect(amount(page, "Balance after tender")).toHaveText("KES 59.50");
    await expect(
      page.getByRole("button", { name: "Record sale" }),
    ).toBeDisabled();

    await page.goto(orderUrl);
    await page.getByText("Request a test refund", { exact: true }).click();
    await page.getByLabel("Refund amount").fill("50.25");
    await page
      .getByLabel("Reason for refund")
      .fill("Synthetic item returned damaged");
    await page.getByLabel("Return item (optional)").selectOption({ index: 1 });
    await page.getByLabel("Condition of returned item").fill("Seal broken");
    await page.getByLabel("Stock disposition").selectOption("QUARANTINE");
    await page.getByLabel(/I confirm this simulated refund/).check();
    await page.getByRole("button", { name: "Submit for approval" }).click();
    await expect(page.getByLabel("Return disposition")).toContainText(
      `1 × ${sku} · Quarantine · Seal broken`,
    );
    await expect(page.getByLabel("Refund decision")).toHaveCount(0);
    await signOut(page);

    await signIn(page, email, reviewerPassword, `Counter reviewer ${key}`);
    await page.goto(orderUrl);
    await expect(page.getByLabel("Return disposition")).toContainText(
      "Quarantine · Seal broken",
    );
    await page.getByLabel("Refund decision").selectOption("APPROVED");
    await page
      .getByLabel("Decision reason")
      .fill("Verified the synthetic returned unit and original tender");
    await page.getByLabel(/I have reviewed the original tender/).check();
    await page.getByRole("button", { name: "Record decision" }).click();
    await expect(amount(page, "Refunded")).toHaveText("KES 50.25");
    await page.goto(`${erp}/inventory?q=${encodeURIComponent(sku)}`);
    await expect(
      page
        .getByRole("row")
        .filter({ hasText: sku })
        .filter({ hasText: "Return damaged" }),
    ).toContainText("Approved return disposition");
  } finally {
    await Promise.all([
      admin(`admin/users/${approver.id}`, "PATCH", { active: false }),
      manager(`admin/products/${product.id}`, "DELETE"),
    ]);
  }
});

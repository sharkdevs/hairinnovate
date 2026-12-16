import { randomInt, randomUUID } from "node:crypto";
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

test("a counter sale combines two separate SKU searches without leaving the register", async ({
  page,
  request,
}) => {
  test.setTimeout(240000);
  assertTestEnvironment(process.env);
  const password = process.env.SEED_PASSWORD!;
  const key = randomUUID().slice(0, 8);
  const buyer = `Register buyer ${key}`;
  const phone = `+2547${randomInt(10000000, 99999999)}`;
  const skuA = `REG-ALPHA-${key}`,
    skuB = `REG-BETA-${key}`;
  const manager = await authorized(request, "manager", password);
  const { category } = await manager("store/products/sample-studio-wig", "GET");
  const make = (label: string, sku: string, price: string) =>
    manager("admin/products", "POST", {
      name: `Register ${label} ${key}`,
      slug: `register-${label}-${key}`,
      description: "Isolated synthetic register fixture",
      categoryId: category.id,
      published: true,
      variants: [{ sku, price }],
    });
  const alpha = await make("alpha", skuA, "50.25");
  const beta = await make("beta", skuB, "30.10");
  try {
    const variantA: string = alpha.variants[0].id,
      variantB: string = beta.variants[0].id;
    const { items: locations } = await manager(
      "admin/inventory/locations",
      "GET",
    );
    const shop = locations.find(
      (l: { name: string }) => l.name === "Demo shop",
    );
    for (const variantId of [variantA, variantB])
      await manager("admin/inventory/adjustments", "POST", {
        variantId,
        locationId: shop.id,
        quantityDelta: 5,
        reason: "Synthetic register stock",
      });
    const customer = await manager("admin/customers", "POST", {
      name: buyer,
      phone,
    });

    await page.goto(`${erp}/login`);
    await page.getByLabel("Email address").fill("manager@example.test");
    await page.getByLabel("Password", { exact: true }).fill(password);
    await takeStaffLoginSlot();
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(
      page.getByRole("heading", { name: "Dashboard" }),
    ).toBeVisible();

    // An initial ?q= with no match still opens the register, which recovers without leaving the page.
    const find = page.getByLabel("Find item by name or SKU");
    const lineOne = page.getByRole("group", {
      name: "Sale line 1",
      exact: true,
    });
    const options = (line: typeof lineOne) =>
      line.getByLabel("Product option").locator("option");
    const add = page.getByRole("button", { name: "Add sale line" });
    await page.goto(`${erp}/pos?q=NO-MATCH-${key}`);
    await expect(find).toHaveValue(`NO-MATCH-${key}`);
    await expect(
      page.getByText(`No sellable item matches “NO-MATCH-${key}”.`),
    ).toBeVisible();
    await expect(options(lineOne)).toHaveCount(1);
    await find.fill(skuA);
    await find.press("Enter");
    await expect(
      page.getByText(`Found 1 sellable option for “${skuA}”.`),
    ).toBeVisible();
    await expect(options(lineOne)).toHaveCount(2);
    await expect(page).toHaveURL(`${erp}/pos?q=NO-MATCH-${key}`);

    // A one-option ?q= entry seeds the only search box; no second, navigating search is offered.
    await page.goto(`${erp}/pos?q=${skuA}`);
    await expect(find).toHaveValue(skuA);
    await expect(page.getByLabel("Search full catalogue")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Find products" }),
    ).toHaveCount(0);
    await expect(page.locator('form[action="/pos"]')).toHaveCount(0);
    await expect(options(lineOne)).toHaveCount(2);
    await expect(add).toBeDisabled();
    await page
      .getByLabel("Stock location")
      .selectOption({ label: "Demo shop" });
    await lineOne.getByLabel("Product option").selectOption(variantA);
    await lineOne.getByLabel("Quantity", { exact: true }).fill("2");
    await expect(add).toBeEnabled();

    const people = page.getByLabel("Search by name or phone");
    await people.fill(phone);
    await people.press("Enter");
    await expect(page.getByText(/Showing 1 of 1 matches/)).toBeVisible();
    await page
      .getByLabel("Customer (leave blank for guest)")
      .selectOption({ label: buyer });
    await page.getByText("Apply a discount", { exact: true }).click();
    await page.getByLabel("Discount amount (KES)").fill("3.25");
    await page.getByLabel("Discount reason").fill("Synthetic counter search");
    const tender = page.getByLabel("Cash tender amount (KES)");
    await tender.fill("50.00");
    await expect(amount(page, "Total due")).toHaveText("KES 97.25");
    await expect(amount(page, "Balance after tender")).toHaveText("KES 47.25");
    const confirm = page.getByLabel(/I confirm the selected stock/);
    await confirm.check();

    // Enter in a field of a ready sale records nothing; Enter in the item search only searches.
    await tender.press("Enter");
    await lineOne.getByLabel("Quantity", { exact: true }).press("Enter");
    await find.fill(skuB);
    await find.press("Enter");
    await expect(
      page.getByText(`Found 1 sellable option for “${skuB}”.`),
    ).toBeVisible();
    await expect(page).toHaveURL(`${erp}/pos?q=${skuA}`);
    await expect(confirm).toBeChecked();
    await expect(
      page.getByLabel("Stock location").locator("option:checked"),
    ).toHaveText("Demo shop");
    await expect(lineOne.getByLabel("Product option")).toHaveValue(variantA);
    await expect(options(lineOne)).toHaveCount(3);
    await expect(lineOne.getByLabel("Quantity", { exact: true })).toHaveValue(
      "2",
    );
    await expect(page.getByLabel("Sale channel")).toHaveValue("POS");
    await expect(
      page.getByLabel("Customer (leave blank for guest)"),
    ).toHaveValue(customer.id);
    await expect(page.getByLabel("Discount amount (KES)")).toHaveValue("3.25");
    await expect(page.getByLabel("Discount reason")).toHaveValue(
      "Synthetic counter search",
    );
    await expect(tender).toHaveValue("50.00");

    await add.click();
    const lineTwo = page.getByRole("group", {
      name: "Sale line 2",
      exact: true,
    });
    await lineTwo.getByLabel("Product option").selectOption(variantB);
    await expect(amount(page, "Subtotal")).toHaveText("KES 130.60");
    await expect(amount(page, "Discount")).toHaveText("KES 3.25");
    await expect(amount(page, "Total due")).toHaveText("KES 127.35");
    await expect(amount(page, "Balance after tender")).toHaveText("KES 77.35");
    await expect(lineOne).toContainText("KES 50.25");
    await expect(lineOne).toContainText("KES 100.50");
    await expect(lineTwo).toContainText("KES 30.10");
    await expect(lineTwo).toContainText("5 available at this location");

    // Later searches replace the results, but each line keeps only its own chosen option.
    await find.fill(`NO-MATCH-${key}`);
    await find.press("Enter");
    await expect(
      page.getByText(`No sellable item matches “NO-MATCH-${key}”.`),
    ).toBeVisible();
    for (const [line, variant] of [
      [lineOne, variantA],
      [lineTwo, variantB],
    ] as const) {
      await expect(line.getByLabel("Product option")).toHaveValue(variant);
      await expect(options(line)).toHaveCount(2);
    }
    await page.getByRole("button", { name: "Clear search" }).click();
    await expect(find).toHaveValue("");
    await expect(page.getByText(/Found \d+ sellable options?\./)).toBeVisible();
    await expect(lineOne.getByLabel("Product option")).toHaveValue(variantA);
    await expect(lineTwo.getByLabel("Product option")).toHaveValue(variantB);
    await expect(amount(page, "Total due")).toHaveText("KES 127.35");
    await confirm.check();
    await expect(confirm).toBeChecked();
    await page.getByRole("button", { name: "Record sale" }).click();

    const heading = page.getByRole("heading", { name: /^HI-/ });
    await expect(heading).toBeVisible();
    const order = await heading.innerText();
    const receiptNumber = (
      await page.locator(".page-heading").innerText()
    ).match(/RCT-[a-f0-9]{24}/)?.[0];
    expect(receiptNumber).toBeTruthy();
    await expect(amount(page, "Total")).toHaveText("KES 127.35");
    await expect(amount(page, "Paid")).toHaveText("KES 50.00");
    await expect(amount(page, "Balance")).toHaveText("KES 77.35");
    await expect(page.getByText("Payment status").locator("..")).toContainText(
      "Partially paid",
    );
    for (const [sku, line] of [
      [skuA, "2 × KES 50.25 · KES 100.50"],
      [skuB, "1 × KES 30.10 · KES 30.10"],
    ])
      await expect(
        page.locator("p").filter({ hasText: `SKU: ${sku}` }),
      ).toContainText(line);

    await page.getByRole("link", { name: "View receipt" }).click();
    const receipt = page.getByRole("article", { name: "Customer receipt" });
    await expect(receipt).toContainText(receiptNumber!);
    await expect(receipt).toContainText(order);
    const items = receipt
      .getByRole("list", { name: "Items purchased" })
      .getByRole("listitem");
    await expect(items).toHaveCount(2);
    await expect(items.filter({ hasText: skuA })).toContainText(
      "2 × KES 50.25",
    );
    await expect(items.filter({ hasText: skuA })).toContainText("KES 100.50");
    await expect(items.filter({ hasText: skuB })).toContainText(
      "1 × KES 30.10",
    );
    for (const [label, value] of [
      ["Subtotal", "KES 130.60"],
      ["Discount", "KES 3.25"],
      ["Total", "KES 127.35"],
      ["Initial tender", "KES 50.00"],
      ["Balance at issue", "KES 77.35"],
    ])
      await expect(
        receipt
          .locator("dl > div")
          .filter({ has: page.getByText(label, { exact: true }) })
          .locator("dd"),
      ).toHaveText(value);

    const onHand = async (variantId: string) =>
      (
        await manager(`admin/inventory?variantId=${variantId}`, "GET")
      ).items.find(
        (b: { locationName: string }) => b.locationName === "Demo shop",
      ).onHand;
    expect(await onHand(variantA)).toBe(3);
    expect(await onHand(variantB)).toBe(4);
  } finally {
    await Promise.all([
      manager(`admin/products/${alpha.id}`, "DELETE"),
      manager(`admin/products/${beta.id}`, "DELETE"),
    ]);
  }
});

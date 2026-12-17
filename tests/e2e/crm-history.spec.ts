import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { takeStaffLoginSlot } from "./staff-login-window";

const erp = process.env.ERP_URL ?? "http://127.0.0.1:3101";
const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;

async function signIn(page: Page, role = "manager") {
  const password = process.env.SEED_PASSWORD;
  expect(password, "Local SEED_PASSWORD is required").toBeTruthy();
  await page.goto(`${erp}/login`);
  await page.getByLabel("Email address").fill(`${role}@example.test`);
  await page.getByLabel("Password", { exact: true }).fill(password!);
  await takeStaffLoginSlot();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
}

// Trade changes redirect to the first page of /trade, where a new record may not be listed; wait for the action itself.
async function submitTradeChange(
  page: Page,
  button: string,
  scope: Page | Locator = page,
) {
  const done = page.waitForResponse(
    (r) =>
      r.request().method() === "POST" && new URL(r.url()).pathname === "/trade",
  );
  await scope.getByRole("button", { name: button }).click();
  expect((await done).status()).toBeLessThan(400);
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
}

// Synthetic history only: 100 earlier contacts so the person sorts after the first 100, and 55 earlier orders so the oldest is on the third page.
async function provisionHistory(key: string) {
  assertTestEnvironment(process.env);
  const db = new PrismaClient();
  try {
    const branch = await db.branch.findUniqueOrThrow({
      where: { code: "NBO" },
      select: { id: true },
    });
    const location = await db.location.findFirstOrThrow({
      where: { branchId: branch.id },
      select: { id: true },
    });
    const base = randomInt(10_000_000, 60_000_000);
    const phone = (n: number) => `+2547${base + n}`;
    const fillers = Array.from({ length: 100 }, (_, i) => ({
      id: randomUUID(),
      name: `AA E2E filler ${key} ${String(i).padStart(3, "0")}`,
      phone: phone(i),
    }));
    const person = {
      id: randomUUID(),
      name: `ZZ E2E older ${key}`,
      phone: phone(500),
    };
    await db.customer.createMany({ data: [...fillers, person] });
    await db.customerBranch.createMany({
      data: [...fillers, person].map((c) => ({
        customerId: c.id,
        branchId: branch.id,
      })),
    });
    const start = Date.UTC(2025, 0, 1, 12);
    const orders = Array.from({ length: 55 }, (_, i) => ({
      id: randomUUID(),
      orderNumber: `HI-${randomBytes(12).toString("hex")}`,
      createdAt: new Date(start + i * 60_000),
      branchId: branch.id,
      locationId: location.id,
      customerId: person.id,
      channel: "POS" as const,
      status: "CONFIRMED" as const,
      currency: "KES",
      subtotal: "0",
      total: "0",
    }));
    await db.order.createMany({ data: orders });
    const product = await db.product.create({
      data: {
        name: `E2E wholesale ${key}`,
        slug: `e2e-wholesale-${key}`,
        description: "Synthetic wholesale fixture",
        category: {
          create: {
            slug: `e2e-wholesale-${key}`,
            name: `E2E wholesale ${key}`,
          },
        },
      },
    });
    for (const suffix of ["A", "B"])
      await db.productVariant.create({
        data: {
          productId: product.id,
          sku: `E2E-${key}-${suffix}`,
          price: "99.99",
          currency: "KES",
        },
      });
    return {
      person,
      oldest: orders[0]!.orderNumber,
      newest: orders[54]!.orderNumber,
    };
  } finally {
    await db.$disconnect();
  }
}

test("an older customer is found by name and their first sale by its HI- reference", async ({
  page,
}) => {
  test.setTimeout(240000);
  const key = randomUUID().slice(0, 8);
  const { person, oldest, newest } = await provisionHistory(key);
  await signIn(page);

  await page.goto(`${erp}/customers`);
  await page.getByLabel("Search by name or phone").fill(person.name);
  await page.getByRole("button", { name: "Search customers" }).click();
  await page.getByRole("link", { name: person.name }).click();
  await expect(page.getByRole("heading", { name: person.name })).toBeVisible();

  // The newest sale opens the history; the oldest is two pages away, or found directly by its reference.
  await expect(page.getByText(newest)).toBeVisible();
  await expect(page.getByText(oldest)).toHaveCount(0);
  await page.getByRole("link", { name: "Next orders" }).click();
  await expect(
    page.getByText("Showing 21–40 of 55", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(oldest)).toHaveCount(0);
  await page.getByRole("link", { name: "Next orders" }).click();
  await expect(
    page.getByText("Showing 41–55 of 55", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(oldest)).toBeVisible();
  await expect(page.getByRole("link", { name: "Next orders" })).toHaveCount(0);

  await page.goto(`${erp}${new URL(page.url()).pathname}`);
  await page.getByLabel("Find an order by reference").fill(oldest);
  await page.getByRole("button", { name: "Search orders" }).click();
  await expect(page.getByText(oldest)).toBeVisible();
  await expect(page.getByText(newest)).toHaveCount(0);

  // Another reference search in the manual inbox links the same older order and shows its number, not an identifier.
  const campaign = `older-${key}`;
  await page.goto(`${erp}/inbox`);
  await page.getByLabel("Enquiry channel").selectOption("WHATSAPP_MANUAL");
  await page.getByLabel("Contact name").fill(person.name);
  await page.getByLabel("Phone number").fill(person.phone);
  await page.getByRole("button", { name: "Open contact record" }).click();
  await page
    .getByLabel("Find an order by reference (HI-…)")
    .fill(oldest.toUpperCase());
  await page.getByRole("button", { name: "Search orders" }).click();
  await page
    .getByLabel("Related customer order")
    .selectOption({ label: oldest });
  await page.getByLabel("Campaign (optional)").fill(campaign);
  await page.getByRole("button", { name: "Link order" }).click();
  // Synthetic colleague names elsewhere on the record may carry identifiers;
  // the attribution labels and the order chooser must not.
  const attribution = page.getByRole("region", { name: "Order attribution" });
  await expect(
    attribution.getByText(new RegExp(`whatsapp · ${campaign}`)),
  ).toBeVisible();
  await expect(
    attribution.getByRole("link", { name: oldest, exact: true }),
  ).toBeVisible();
  await expect(attribution).not.toContainText(uuid);

  await page.goto(`${erp}/inbox`);
  await page.getByLabel("Search by name or phone").fill(person.phone);
  await page.getByRole("button", { name: "Search conversations" }).click();
  await expect(page.getByRole("link", { name: person.name })).toBeVisible();
});

test("the counter finds an older customer without resetting the basket", async ({
  page,
}) => {
  test.setTimeout(240000);
  const key = randomUUID().slice(0, 8);
  const { person } = await provisionHistory(key);
  await signIn(page);
  await page.goto(`${erp}/pos`);
  await page.getByLabel("Sale channel").selectOption("TRADE");
  await page.getByLabel("Stock location").selectOption({ label: "Demo shop" });
  await page.getByLabel("Product option").selectOption({ index: 1 });
  const option = await page.getByLabel("Product option").inputValue();
  await page.getByLabel("Quantity", { exact: true }).fill("3");

  await expect(
    page
      .getByLabel("Approved trade customer")
      .locator("option")
      .filter({ hasText: person.name }),
  ).toHaveCount(0);
  await page.getByLabel("Search by name or phone").fill(person.phone);
  await page.getByRole("button", { name: "Find contacts" }).click();
  await expect(page.getByText(/Showing 1 of 1 matches/)).toBeVisible();
  await page
    .getByLabel("Approved trade customer")
    .selectOption({ label: person.name });

  await expect(page.getByLabel("Quantity", { exact: true })).toHaveValue("3");
  await expect(page.getByLabel("Product option")).toHaveValue(option);
  await expect(
    page.getByLabel("Stock location").locator("option:checked"),
  ).toHaveText("Demo shop");
  await expect(page.getByLabel("Sale channel")).toHaveValue("TRADE");
  await expect(page.getByLabel("Approved trade customer")).toHaveValue(
    person.id,
  );
});

test("a wholesale list prices several SKUs and an older customer can be given an account", async ({
  page,
}) => {
  test.setTimeout(240000);
  const key = randomUUID().slice(0, 8);
  const { person } = await provisionHistory(key);
  const list = `E2E multi ${key}`,
    business = `E2E older business ${key}`;
  await signIn(page);
  await page.goto(`${erp}/trade`);
  await page.getByText("Base prices", { exact: true }).click();
  await page.getByLabel("List name").fill(list);
  await page.getByLabel("Search SKUs by name or code").fill(key);
  await page.getByRole("button", { name: "Find SKUs" }).click();
  await expect(page.getByText(/Found 2 SKUs/)).toBeVisible();
  await page
    .getByLabel("Variant", { exact: true })
    .selectOption({ label: `E2E wholesale ${key} · E2E-${key}-A` });
  await page.getByLabel("Trade unit price (KES)").fill("40.00");
  await page.getByLabel("SKU minimum units").fill("2");
  await page.getByRole("button", { name: "Add another SKU" }).click();
  await page
    .getByLabel("Variant for line 2")
    .selectOption({ label: `E2E wholesale ${key} · E2E-${key}-B` });
  await page.getByLabel("Price for line 2 (KES)").fill("55.50");
  await page.getByLabel("Minimum for line 2").fill("5");
  await submitTradeChange(page, "Create base price list");

  await page.goto(`${erp}/trade?bq=${encodeURIComponent(list)}`);
  await page.getByText("Base prices", { exact: true }).click();
  // The saved list, not the variant choices in the entry form, shows each SKU with its own terms.
  const saved = page
    .getByRole("heading", { name: list, exact: true })
    .locator("..");
  await expect(
    saved.getByText(
      `E2E wholesale ${key} · E2E-${key}-A · KES 40.00 · minimum 2`,
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    saved.getByText(
      `E2E wholesale ${key} · E2E-${key}-B · KES 55.50 · minimum 5`,
      { exact: true },
    ),
  ).toBeVisible();
  await expect(saved).not.toContainText(uuid);

  await page.getByText("Branch price lists", { exact: true }).click();
  await page
    .getByLabel("Base price list", { exact: true })
    .selectOption({ label: list });
  await page.getByLabel("Minimum units", { exact: true }).fill("2");
  await submitTradeChange(page, "Assign branch price list");

  await page.goto(
    `${erp}/trade?lq=${encodeURIComponent(list)}&bq=${encodeURIComponent(list)}`,
  );
  await page.getByText("Create trade account", { exact: true }).first().click();
  await page.getByLabel("Search by name or phone").fill(person.phone);
  await page.getByRole("button", { name: "Find contacts" }).click();
  await page
    .getByLabel("Customer", { exact: true })
    .selectOption({ label: person.name });
  await page.getByLabel("Business name").fill(business);
  await page
    .getByLabel("Branch price list", { exact: true })
    .selectOption({ label: `${list} · minimum 2` });
  await submitTradeChange(page, "Create trade account");

  await page.goto(`${erp}/trade?aq=${encodeURIComponent(business)}`);
  const account = page
    .locator("details")
    .filter({ has: page.locator("summary").filter({ hasText: business }) });
  await account.locator("summary").click();
  // Other journeys' fixtures may appear elsewhere on /trade; this account shows its contact and terms, never an identifier.
  await expect(
    account.getByText(`${person.name} · ${person.phone} · ${list}`, {
      exact: true,
    }),
  ).toBeVisible();
  await expect(account).not.toContainText(uuid);
  await account.getByLabel("Account status").selectOption("APPROVED");
  await account.getByRole("checkbox").check();
  await submitTradeChange(page, "Save account status", account);

  await page.goto(`${erp}/trade?aq=${encodeURIComponent(business)}`);
  await expect(
    page.locator("summary").filter({ hasText: business }),
  ).toHaveText(`${business} · Approved`);
});

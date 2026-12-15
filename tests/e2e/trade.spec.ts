import { randomInt, randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../../apps/api/src/auth/password";
import { resolveOfflineIntent } from "../../scripts/offline-provider";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { takeStaffLoginSlot } from "./staff-login-window";

const shop = process.env.STOREFRONT_URL ?? "http://127.0.0.1:3100",
  erp = process.env.ERP_URL ?? "http://127.0.0.1:3101";

// Provision only a synthetic buyer credential. The trade account, approvals, order, stock and attribution go through the real interfaces.
async function provisionBuyer(name: string, phone: string, password: string) {
  assertTestEnvironment(process.env);
  const db = new PrismaClient();
  try {
    const branch = await db.branch.findUniqueOrThrow({
      where: { code: "NBO" },
      select: { id: true },
    });
    await db.customer.create({
      data: {
        name,
        phone,
        passwordHash: await hashPassword(password),
        branches: { create: { branchId: branch.id } },
      },
    });
  } finally {
    await db.$disconnect();
  }
}
async function metrics(page: Page) {
  await page.goto(`${erp}/reports`);
  await expect(
    page.getByRole("heading", { name: "Sales by channel" }),
  ).toBeVisible();
  const row = page.locator("tbody tr").filter({
    has: page.getByRole("rowheader", { name: "Trade", exact: true }),
  });
  if (!(await row.count()))
    return { orders: 0, gross: 0, paid: 0, exceptions: 0 };
  const cells = await row.locator("td").allInnerTexts();
  const num = (i: number) =>
    Number(cells[i]!.replace(/^KES\s*/, "").replaceAll(",", ""));
  return { orders: num(0), gross: num(1), paid: num(2), exceptions: num(7) };
}
test("approved wholesale order connects a manual conversation and reconciles into the branch sales report", async ({
  page,
  browser,
}) => {
  test.setTimeout(240000);
  const password = process.env.SEED_PASSWORD!;
  const key = randomUUID().slice(0, 8),
    name = `E2E trade ${key}`,
    phone = `+2547${randomInt(10000000, 99999999)}`;
  const list = `E2E list ${key}`,
    business = `E2E business ${key}`,
    campaign = `assisted-${key}`;
  await provisionBuyer(name, phone, password);
  await page.goto(`${erp}/login`);
  await page.getByLabel("Email address").fill("manager@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await takeStaffLoginSlot();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await page.goto(`${erp}/trade`);
  await page.getByText("Base prices", { exact: true }).click();
  await page.getByLabel("List name").fill(list);
  await page
    .getByLabel("Variant", { exact: true })
    .selectOption({ label: "Sample Studio Wig · SYN-WIG-01" });
  await page.getByLabel("Trade unit price (KES)").fill("25.00");
  await page.getByLabel("SKU minimum units").fill("2");
  await page.getByRole("button", { name: "Create base price list" }).click();
  await expect(
    page
      .getByLabel("Base price list", { exact: true })
      .locator("option")
      .filter({ hasText: list }),
  ).toHaveCount(1);
  await page.getByText("Branch price lists", { exact: true }).click();
  await page
    .getByLabel("Base price list", { exact: true })
    .selectOption({ label: list });
  await page.getByLabel("Minimum units", { exact: true }).fill("2");
  await page.getByRole("button", { name: "Assign branch price list" }).click();
  await expect(
    page
      .locator('select[name="listId"] option')
      .filter({ hasText: `${list} · minimum 2` }),
  ).toHaveCount(1);
  await page.getByText("Create trade account", { exact: true }).first().click();
  // A branch can have more contacts than the initial choices; find this buyer the way staff would.
  await page.getByLabel("Search by name or phone").fill(phone);
  await page.getByRole("button", { name: "Find contacts" }).click();
  await expect(page.getByText("Showing 1 of 1 matches.")).toBeVisible();
  await page
    .getByLabel("Customer", { exact: true })
    .selectOption({ label: name });
  await page.getByLabel("Business name").fill(business);
  await page
    .getByLabel("Branch price list", { exact: true })
    .selectOption({ label: `${list} · minimum 2` });
  await page.getByRole("button", { name: "Create trade account" }).click();
  await page.locator("summary").filter({ hasText: business }).click();
  const account = page
    .locator("details")
    .filter({ has: page.locator("summary").filter({ hasText: business }) });
  await account.getByLabel("Account status").selectOption("APPROVED");
  await account.getByRole("checkbox").check();
  await account.getByRole("button", { name: "Save account status" }).click();
  await expect(
    page.locator("summary").filter({ hasText: business }),
  ).toContainText("Approved");
  const before = await metrics(page);
  const shopper = await browser.newPage();
  let reference = "";
  try {
    await shopper.goto(`${shop}/account`);
    await shopper.getByLabel("Phone number").fill(phone);
    await shopper.getByLabel("Password", { exact: true }).fill(password);
    await shopper.getByRole("button", { name: "Sign in" }).click();
    await expect(
      shopper.getByRole("heading", { name: "Your account" }),
    ).toBeVisible();
    await shopper.goto(`${shop}/shop/sample-studio-wig`);
    await shopper.getByRole("button", { name: "Add to bag" }).click();
    await shopper
      .getByRole("link", { name: "Review approved trade pricing" })
      .click();
    await expect(
      shopper.getByRole("heading", { name: "Trade quote not available" }),
    ).toBeVisible();
    await expect(
      shopper.getByText(
        /^Your approved trade minimum for SYN-WIG-01 is 2 units; your bag has 1\.$/,
      ),
    ).toBeVisible();
    await expect(
      shopper.getByRole("button", { name: "Change to 2 for SYN-WIG-01" }),
    ).toBeVisible();
    await shopper.getByRole("link", { name: "Return to bag" }).click();
    await shopper.getByLabel("Quantity for SYN-WIG-01").fill("2");
    await shopper.getByRole("button", { name: "Update quantity" }).click();
    await shopper
      .getByRole("link", { name: "Review approved trade pricing" })
      .click();
    await expect(
      shopper.getByRole("heading", { name: "Trade quote", exact: true }),
    ).toBeVisible();
    await expect(
      shopper.getByText("Subtotal: KES 50.00", { exact: true }),
    ).toBeVisible();
    // The trade form's first entry is fulfilment; the pilot notice precedes it.
    await expect(shopper.locator("#checkout-pilot-notice")).toContainText(
      "use fictional details only",
    );
    expect(
      await shopper.evaluate(() => {
        const note = document.getElementById("checkout-pilot-notice"),
          first = document.getElementById("checkout-method");
        return !!(
          note &&
          first &&
          note.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING
        );
      }),
    ).toBe(true);
    await shopper.getByRole("checkbox").check();
    await shopper
      .getByRole("button", { name: "Place test trade order" })
      .click();
    reference = await shopper
      .getByRole("heading", { name: /^HI-/ })
      .innerText();
    await shopper
      .getByRole("button", { name: "Initiate test payment" })
      .click();
    await expect(shopper.getByRole("status")).toContainText(
      "Test payment initiated",
    );
    await resolveOfflineIntent("test", reference, "SUCCEEDED");
    await shopper.getByRole("link", { name: "Refresh status" }).click();
    await expect(shopper.getByText("Confirmed", { exact: true })).toBeVisible();
  } finally {
    await shopper.close();
  }
  await page.goto(`${erp}/inbox`);
  await page.getByLabel("Enquiry channel").selectOption("WHATSAPP_MANUAL");
  await page.getByLabel("Contact name").fill(name);
  await page.getByLabel("Phone number").fill(phone);
  await page.getByRole("button", { name: "Open contact record" }).click();
  await page.getByLabel("Team member").selectOption({ label: "Demo admin" });
  await page.getByRole("button", { name: "Assign record" }).click();
  await expect(
    page.locator("section.panel > p").filter({ hasText: /^Demo admin$/ }),
  ).toBeVisible();
  await page
    .getByLabel("New internal note")
    .fill(`Synthetic manual enquiry ${key}`);
  await page.getByRole("button", { name: "Save note (do not send)" }).click();
  await expect(
    page.getByText(`Synthetic manual enquiry ${key}`, { exact: true }),
  ).toBeVisible();
  await page
    .getByLabel("Related customer order")
    .selectOption({ label: reference });
  await page.getByLabel("Campaign (optional)").fill(campaign);
  await page.getByRole("button", { name: "Link order" }).click();
  await expect(
    page.getByText(new RegExp(`whatsapp · ${campaign}`)),
  ).toBeVisible();
  await page.goto(`${erp}/inbox`);
  await page.getByLabel("Enquiry channel").selectOption("INSTAGRAM_MANUAL");
  await page.getByLabel("Contact name").fill(name);
  await page.getByLabel("Phone number").fill(phone);
  await page.getByRole("button", { name: "Open contact record" }).click();
  await page
    .getByLabel("Related customer order")
    .selectOption({ label: reference });
  await page.getByLabel("Campaign (optional)").fill(campaign);
  await page.getByRole("button", { name: "Link order" }).click();
  await expect(
    page.getByText(new RegExp(`instagram · ${campaign}`)),
  ).toBeVisible();
  const after = await metrics(page);
  expect(after).toEqual({
    orders: before.orders + 1,
    gross: before.gross + 50,
    paid: before.paid + 50,
    exceptions: before.exceptions,
  });
  await page.goto(erp);
  const performance = page.getByRole("region", {
    name: "Sales and collections",
  });
  const trade = performance.getByRole("row").filter({
    has: page.getByRole("rowheader", { name: "Trade", exact: true }),
  });
  await expect(trade.locator("td").first()).toHaveText(String(after.orders));
  await expect(
    performance.getByRole("rowheader", { name: "Manual enquiry" }).first(),
  ).toBeVisible();
});

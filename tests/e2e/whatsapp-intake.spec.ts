import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomInt, randomUUID } from "node:crypto";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { takeStaffLoginSlot } from "./staff-login-window";
import { addAndOpenCart } from "./cart-steps";

const erp = process.env.ERP_URL ?? "http://127.0.0.1:3101";
const shop = process.env.STOREFRONT_URL ?? "http://127.0.0.1:3100";

test("W-07: a simulated WhatsApp enquiry leads through a copied retail option to one linked order", async ({
  page,
  browser,
}) => {
  assertTestEnvironment(process.env);
  test.setTimeout(240000);
  const eventId = randomUUID();
  const digits = `7${randomInt(10000000, 99999999)}`;
  const phone = `+254${digits}`;
  const question = "Is the sample studio wig in stock?";
  await page.goto(`${erp}/login`);
  await page.getByLabel("Email address").fill("support@example.test");
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.SEED_PASSWORD!);
  await takeStaffLoginSlot();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await page.goto(`${erp}/inbox`);
  await page.getByRole("link", { name: "Simulate WhatsApp enquiry" }).click();
  await expect(
    page.getByRole("heading", { name: "Simulate WhatsApp enquiry" }),
  ).toBeVisible();
  async function submit(text: string) {
    await page.getByLabel("Test event ID").fill(eventId);
    await page.getByLabel("Synthetic phone number").fill(phone);
    await page.getByLabel("Enquiry text").fill(text);
    await page
      .getByRole("button", { name: "Record simulated enquiry" })
      .click();
  }
  await submit(question);
  await expect(
    page.getByText("Simulated WhatsApp enquiry", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText(question, { exact: true })).toBeVisible();
  await expect(
    page.getByText(/Recorded by Demo support.*Nairobi/),
  ).toBeVisible();
  const conversation = page.url();
  const profile = page.getByRole("link", { name: "View customer profile" });
  await expect(profile).toBeVisible();
  const originalProfile = await profile.getAttribute("href");
  await expect(page.getByRole("main")).toContainText(
    "No account is connected. Nothing is sent.",
  );
  await page.getByLabel("Team member").selectOption({ label: "Demo admin" });
  await page.getByRole("button", { name: "Assign record" }).click();
  await expect(
    page.getByText("Demo admin", { exact: true }).filter({ visible: true }),
  ).toBeVisible();
  await page.goto(`${erp}/inbox/simulate`);
  await submit("Conflicting retry");
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "event ID",
  );
  await expect(page.getByLabel("Test event ID")).toHaveValue(eventId);
  await page.getByLabel("Enquiry text").fill(question);
  await page.getByRole("button", { name: "Record simulated enquiry" }).click();
  await expect(page).toHaveURL(conversation);
  await expect(page.getByText(question, { exact: true })).toHaveCount(1);
  await expect(page.getByText("Conflicting retry")).toHaveCount(0);

  const picker = page.getByRole("region", { name: "Public product link" });
  await picker.getByLabel("Product name or SKU").fill("SYN-WIG");
  await picker.getByRole("button", { name: "Search shop" }).click();
  const sku = "SYN-WIG-01";
  await picker.getByLabel("In-stock retail option").selectOption({
    label: `${sku} · Sample Studio Wig`,
  });
  await expect(picker).toContainText("KES 100.00");
  await expect(picker).toContainText("Length: 16 in");
  await expect(page.getByText(question, { exact: true })).toHaveCount(1);

  // Capture only this page's write, then exercise the denied-clipboard fallback.
  const writes: string[] = [];
  await page.exposeFunction("captureProductLink", (text: string) => {
    if (writes.length) throw new Error("Clipboard unavailable");
    writes.push(text);
  });
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: Reflect.get(window, "captureProductLink") },
    });
  });
  const copy = picker.getByRole("button", { name: "Copy product link" });
  await copy.click();
  await expect(picker.getByRole("status")).toContainText("Product link copied");
  const href = writes[0]!;
  const url = new URL(href);
  const variantId = url.searchParams.get("variant")!;
  expect(variantId).toMatch(/^[a-f0-9-]{36}$/);
  expect(url.searchParams.get("v")).toMatch(/^[a-f0-9]{16}$/);
  expect([...url.searchParams.keys()].sort()).toEqual(["v", "variant"]);
  expect(href).toBe(`${shop}/shop/sample-studio-wig${url.search}`);
  await copy.click();
  await expect(picker.getByRole("status")).toContainText("Select the link");
  const fallback = picker.getByLabel("Public shop link");
  await expect(fallback).toHaveValue(href);
  await fallback.focus();
  await expect(fallback).toHaveJSProperty("selectionStart", 0);
  await expect(fallback).toHaveJSProperty("selectionEnd", href.length);

  const shopper = await browser.newPage();
  let reference: string;
  try {
    await shopper.goto(href);
    const choice = shopper.getByRole("radio", {
      name: /SYN-WIG-01.*KSh 100\.00/,
    });
    await expect(choice).toBeChecked();
    await expect(choice).toHaveAttribute("value", variantId);
    await addAndOpenCart(shopper);
    await expect(
      shopper.getByRole("article").filter({ hasText: sku }),
    ).toContainText("KSh 100.00 each");
    await shopper.getByRole("link", { name: "Continue to checkout" }).click();
    await shopper.getByLabel("Full name").fill("Synthetic shopper");
    await shopper.getByLabel("Phone number").fill(`0${digits}`);
    await shopper.getByRole("checkbox").check();
    await shopper.getByRole("button", { name: "Place test order" }).click();
    reference = await shopper
      .getByRole("heading", { name: /^HI-/ })
      .innerText();
    await expect(
      shopper.getByText("Pending payment", { exact: true }).first(),
    ).toBeVisible();
  } finally {
    await shopper.close();
  }
  await page.goto(conversation);
  await page
    .getByLabel("Related customer order")
    .selectOption({ label: reference });
  const campaign = `sim-${eventId.slice(0, 8)}`;
  await page.getByLabel("Campaign (optional)").fill(campaign);
  await page.getByRole("button", { name: "Link order" }).click();
  await expect(
    page.getByText(new RegExp(`whatsapp · ${campaign}`)),
  ).toBeVisible();

  const db = new PrismaClient();
  try {
    const order = await db.order.findUniqueOrThrow({
      where: { orderNumber: reference },
      select: {
        customerId: true,
        branchId: true,
        status: true,
        items: {
          select: {
            variantId: true,
            sku: true,
            quantity: true,
            unitPrice: true,
          },
        },
        attributionTouchpoints: {
          select: { conversationId: true, source: true, customerId: true },
        },
      },
    });
    const conversationId = new URL(conversation).pathname.split("/").at(-1);
    expect(order.status).toBe("PENDING_PAYMENT");
    expect(order.items).toHaveLength(1);
    expect(order.items[0]).toMatchObject({ variantId, sku, quantity: 1 });
    expect(order.items[0]!.unitPrice.toFixed(2)).toBe("100.00");
    expect(order.attributionTouchpoints).toEqual([
      { conversationId, source: "whatsapp", customerId: order.customerId },
    ]);
    const customerPath = `/customers/${order.customerId}`;
    expect(originalProfile).toBe(customerPath);
    await expect(profile).toHaveAttribute("href", customerPath);
    await profile.click();
    await expect(page).toHaveURL(`${erp}${customerPath}`);
    await expect(page.getByText(phone, { exact: true })).toBeVisible();
    const history = page.getByRole("region", { name: "Orders", exact: true });
    await expect(history.getByText(reference, { exact: true })).toBeVisible();
    // Support can see the branch history, but cannot open order details.
    await expect(history.getByRole("link", { name: reference })).toHaveCount(0);

    const matches = await db.customer.findMany({
      where: { phone: { in: [phone, `0${digits}`] } },
      select: {
        id: true,
        phone: true,
        conversations: { select: { id: true, branchId: true } },
        _count: { select: { consents: true, orders: true } },
      },
    });
    expect(matches).toEqual([
      {
        id: order.customerId,
        phone,
        conversations: [{ id: conversationId, branchId: order.branchId }],
        _count: { consents: 0, orders: 1 },
      },
    ]);
  } finally {
    await db.$disconnect();
  }
});

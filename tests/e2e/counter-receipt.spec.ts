import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { lock } from "../../apps/api/src/commerce/shared";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { takeStaffLoginSlot } from "./staff-login-window";

const erp = process.env.ERP_URL ?? "http://127.0.0.1:3101";

async function historicalSale() {
  assertTestEnvironment(process.env);
  const db = new PrismaClient();
  try {
    const { id: locationId, branchId } = await db.location.findUniqueOrThrow({
      where: { code: "NBO-SHOP" },
    });
    const { id: variantId } = await db.productVariant.findUniqueOrThrow({
      where: { sku: "SYN-WIG-01" },
    });
    const suffix = randomUUID().replaceAll("-", "").slice(0, 24);
    const orderNumber = `HI-${suffix}`,
      receiptNumber = `RCT-${suffix}`;
    const currency = "KES",
      issuedAt = new Date("2025-01-01T22:15:00.000Z");
    const { id } = await db.order.create({
      data: {
        branchId,
        locationId,
        orderNumber,
        currency,
        createdAt: issuedAt,
        channel: "POS",
        status: "CONFIRMED",
        paymentStatus: "PARTIALLY_PAID",
        contactName: "Private synthetic contact",
        discountReason: "Private approval note",
        subtotal: "100.50",
        discountTotal: "3.25",
        total: "97.25",
        paid: "20.25",
        items: {
          create: {
            variantId,
            sku: "OLD-SKU",
            quantity: 2,
            unitPrice: "50.25",
            lineTotal: "100.50",
            selection: {
              name: "Original style",
              attributes: { Texture: "Curly" },
              thumbnail: null,
            },
          },
        },
        receipt: {
          create: {
            receiptNumber,
            currency,
            amountPaid: "20.25",
            balance: "77.00",
            issuedAt,
          },
        },
        payments: {
          create: {
            currency,
            method: "CASH",
            amount: "20.25",
            captured: "20.25",
            status: "SUCCEEDED",
            createdAt: issuedAt,
          },
        },
      },
    });
    return { id, orderNumber, receiptNumber, variantId, locationId };
  } finally {
    await db.$disconnect();
  }
}

const summary = (page: Page, label: string) =>
  page
    .locator("dl > div")
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator("dd");

test("cashier recovers an unconfirmed balance payment without taking cash twice, then prints the original counter receipt", async ({
  page,
}) => {
  test.setTimeout(240000);
  const sale = await historicalSale();
  const db = new PrismaClient();
  const recorded = async () => {
    const [payments, cash, movements, stock] = await Promise.all([
      db.payment.findMany({
        where: { orderId: sale.id },
        orderBy: { createdAt: "asc" },
        select: { method: true, captured: true },
      }),
      db.auditEvent.count({
        where: {
          action: "POS_TENDER_RECORDED",
          details: { path: ["orderId"], equals: sale.id },
        },
      }),
      db.inventoryMovement.count({ where: { referenceId: sale.id } }),
      db.inventoryBalance.findUnique({
        where: {
          variantId_locationId: {
            variantId: sale.variantId,
            locationId: sale.locationId,
          },
        },
        select: { onHand: true, reserved: true, unavailable: true },
      }),
    ]);
    return {
      payments: payments.map((p) => `${p.method} ${p.captured.toFixed(2)}`),
      cash,
      movements,
      stock,
    };
  };
  try {
    const atStart = await recorded();
    expect(atStart).toMatchObject({
      payments: ["CASH 20.25"],
      cash: 0,
      movements: 0,
    });
    await page.goto(`${erp}/login`);
    await page.getByLabel("Email address").fill("cashier@example.test");
    await page
      .getByLabel("Password", { exact: true })
      .fill(process.env.SEED_PASSWORD!);
    await takeStaffLoginSlot();
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(
      page.getByRole("heading", { name: "Dashboard" }),
    ).toBeVisible();
    await page.goto(`${erp}/orders/${sale.id}`);
    await expect(
      page.getByText("Private synthetic contact", { exact: false }),
    ).toBeVisible();
    const amount = page.getByLabel("Additional cash tender");
    const form = page.locator("form").filter({ has: amount });
    const record = async (value: string) => {
      await amount.fill(value);
      await page.getByLabel("I confirm this test cash tender.").check();
      await page.getByRole("button", { name: "Record payment" }).click();
    };

    // Hold this disposable order's own lock so the payment commits only after the register stops waiting.
    let release!: () => void;
    const released = new Promise<void>((resolve) => {
      release = () => resolve();
    });
    let held!: () => void;
    const locked = new Promise<void>((resolve) => {
      held = () => resolve();
    });
    const holding = db.$transaction(
      async (tx) => {
        await lock(tx, `order:${sale.id}`);
        held();
        await released;
      },
      { maxWait: 10000, timeout: 120000 },
    );
    try {
      await locked;
      await record("30.00");
      const unconfirmed = form.getByRole("alert");
      await expect(unconfirmed).toContainText(
        "could not confirm this payment",
        { timeout: 60000 },
      );
      await expect(unconfirmed).toContainText("Keep this form open");
      await expect(unconfirmed).not.toContainText("Refresh");
      expect((await recorded()).payments).toEqual(["CASH 20.25"]);
    } finally {
      release();
      await holding;
    }
    await expect
      .poll(async () => (await recorded()).payments, { timeout: 30000 })
      .toEqual(["CASH 20.25", "CASH 30.00"]);

    // Check separately, leaving the original form open with its key.
    const check = await page.context().newPage();
    await check.goto(`${erp}/orders/${sale.id}`);
    const payments = check.locator("section").filter({
      has: check.getByRole("heading", { name: "Payments", exact: true }),
    });
    await expect(payments.getByRole("article")).toHaveCount(2);
    await expect(payments).toContainText("KES 30.00");
    await expect(summary(check, "Paid")).toHaveText("KES 50.25");
    await expect(summary(check, "Balance")).toHaveText("KES 47.00");
    await check.getByRole("link", { name: "View receipt" }).click();
    const sinceIssue = check.getByRole("region", { name: "Since issue" });
    await expect(sinceIssue).toContainText("KES 30.00");
    await expect(
      sinceIssue.getByText("Current balance").locator(".."),
    ).toContainText("KES 47.00");
    await expect(
      check.getByRole("article", { name: "Customer receipt" }),
    ).toContainText("KES 77.00");
    await check.close();

    await record("31.00");
    const changed = form.getByRole("alert");
    await expect(changed).toContainText("already recorded from this form");
    await expect(changed).toContainText("not a failed payment");
    await record("30.00");
    await expect(summary(page, "Balance")).toHaveText("KES 47.00");
    expect(await recorded()).toEqual({
      ...atStart,
      payments: ["CASH 20.25", "CASH 30.00"],
      cash: 1,
    });

    // The recovered order shows a fresh form: no earlier error, nothing confirmed, the new balance.
    const confirm = page.getByLabel("I confirm this test cash tender.");
    await expect(form.getByRole("alert")).toHaveCount(0);
    await expect(confirm).not.toBeChecked();
    await expect(amount).toHaveValue("");
    await expect(amount).toHaveAttribute("max", "47.00");
    await amount.fill("47.00");
    await page.getByRole("button", { name: "Record payment" }).click();
    expect(
      await confirm.evaluate(
        (box) => (box as HTMLInputElement).validity.valueMissing,
      ),
    ).toBe(true);
    await expect(
      page.getByRole("button", { name: "Record payment" }),
    ).toBeEnabled();
    await expect(form.getByRole("alert")).toHaveCount(0);
    expect((await recorded()).payments).toEqual(["CASH 20.25", "CASH 30.00"]);
    await record("47.00");
    await expect(page.getByText("Payment status").locator("..")).toContainText(
      "Succeeded",
    );
    expect(await recorded()).toEqual({
      ...atStart,
      payments: ["CASH 20.25", "CASH 30.00", "CASH 47.00"],
      cash: 2,
    });
  } finally {
    await db.$disconnect();
  }
  await page.getByRole("link", { name: "View receipt" }).click();
  const receipt = page.getByRole("article", { name: "Customer receipt" });
  await expect(receipt).toContainText(sale.receiptNumber);
  const current = page.getByRole("region", { name: "Since issue" });
  await expect(current).toContainText("KES 77.00");
  await expect(
    current.getByText("Current balance").locator(".."),
  ).toContainText("KES 0.00");
  await expect(
    page.getByRole("button", { name: "Print receipt" }),
  ).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText("Private");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);

  await page.emulateMedia({ media: "print" });
  await expect(receipt).toBeVisible();
  for (const text of [
    sale.receiptNumber,
    sale.orderNumber,
    "Original style",
    "Texture: Curly",
    "OLD-SKU",
    "2 × KES 50.25",
    "KES 100.50",
    "KES 3.25",
    "KES 97.25",
    "KES 20.25",
    "KES 77.00",
  ])
    await expect(receipt).toContainText(text, { useInnerText: true });
  await expect(receipt.locator("time")).toHaveText(
    /2 Jan 2025.*1:15.*Nairobi/i,
  );
  await expect(page.locator("body")).toHaveText(await receipt.innerText(), {
    useInnerText: true,
  });
});

import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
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
    return { id, orderNumber, receiptNumber };
  } finally {
    await db.$disconnect();
  }
}

test("cashier prints the original counter receipt after paying the balance", async ({
  page,
}) => {
  test.setTimeout(180000);
  const sale = await historicalSale();
  await page.goto(`${erp}/login`);
  await page.getByLabel("Email address").fill("cashier@example.test");
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.SEED_PASSWORD!);
  await takeStaffLoginSlot();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await page.goto(`${erp}/orders/${sale.id}`);
  await expect(
    page.getByText("Private synthetic contact", { exact: false }),
  ).toBeVisible();
  await page.getByLabel("Additional cash tender").fill("77.00");
  await page.getByLabel("I confirm this test cash tender.").check();
  await page.getByRole("button", { name: "Record payment" }).click();
  await expect(page.getByText("Payment status").locator("..")).toContainText(
    "Succeeded",
  );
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

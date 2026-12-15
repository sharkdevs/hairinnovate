import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { takeStaffLoginSlot } from "./staff-login-window";

const erp = process.env.ERP_URL ?? "http://127.0.0.1:3101";

async function pendingPayment() {
  assertTestEnvironment(process.env);
  const db = new PrismaClient();
  try {
    const { id: locationId, branchId } = await db.location.findUniqueOrThrow({
      where: { code: "NBO-SHOP" },
    });
    const suffix = randomUUID().replaceAll("-", "").slice(0, 24);
    const orderNumber = `HI-${suffix}`,
      providerReference = `test-${suffix}`;
    const paymentId = randomUUID(),
      currency = "KES",
      amount = "41.25";
    await db.order.create({
      data: {
        orderNumber,
        locationId,
        branchId,
        channel: "ONLINE",
        currency,
        status: "PENDING_PAYMENT",
        paymentStatus: "PENDING",
        total: amount,
        subtotal: amount,
        contactName: "Hidden synthetic contact",
        expiresAt: new Date(Date.now() + 1800000),
        payments: {
          create: {
            id: paymentId,
            method: "TEST",
            status: "PENDING",
            currency,
            amount,
            attempts: { create: { provider: "test", providerReference } },
          },
        },
      },
    });
    return { paymentId, orderNumber, providerReference };
  } finally {
    await db.$disconnect();
  }
}

test("manager closes by Nairobi date and reviews a test payment without exposing the lookup in URLs", async ({
  page,
}) => {
  test.setTimeout(180000);
  const { paymentId, orderNumber, providerReference } = await pendingPayment();
  const urls: string[] = [];
  page.on("request", (r) => urls.push(r.url()));
  await page.goto(`${erp}/login`);
  await page.getByLabel("Email address").fill("manager@example.test");
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.SEED_PASSWORD!);
  await takeStaffLoginSlot();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await page.getByRole("link", { name: "Reports", exact: true }).click();
  await page.getByRole("link", { name: "Payment review" }).click();
  await expect(
    page.getByRole("heading", { name: "Payment review" }),
  ).toBeVisible();
  await page.getByLabel("Business date (Nairobi)").fill("2001-02-03");
  await page.getByRole("button", { name: "View closing" }).click();
  await expect(page).toHaveURL(/payments\?date=2001-02-03$/);
  await expect(
    page.getByText("No tenders or approved refunds on this date."),
  ).toBeVisible();
  await expect(
    page.getByText(providerReference, { exact: true }),
  ).toBeVisible();
  const field = page.getByLabel("Payment ID or provider reference");
  await field.fill(providerReference.slice(0, -1));
  await field.press("Enter");
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "No matching payment",
  );
  const match = page.getByRole("region", { name: "Payment details" });
  for (const ref of [paymentId, providerReference]) {
    await field.fill(ref);
    await page.getByRole("button", { name: "Find payment" }).click();
    await expect(field).toHaveValue("");
    await expect(match).toContainText("Pending");
    await expect(match).toContainText("KES 41.25");
    await expect(match).toContainText(providerReference);
  }
  await expect(page.getByText("Hidden synthetic contact")).toHaveCount(0);
  expect(
    urls.some(
      (url) => url.includes(providerReference) || url.includes(paymentId),
    ),
  ).toBe(false);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await match.getByRole("link", { name: orderNumber }).click();
  await expect(
    page.getByRole("heading", { name: orderNumber, level: 1 }),
  ).toBeVisible({ timeout: 60000 });
});

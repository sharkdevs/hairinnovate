import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { lateSuccessAction } from "../../apps/api/src/commerce/payments";
import {
  signTestCallback,
  type TestCallback,
} from "../../apps/api/src/commerce/rules";
import { callbackSecret } from "../../apps/api/src/commerce/shared";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { takeStaffLoginSlot } from "./staff-login-window";

const erp = process.env.ERP_URL ?? "http://127.0.0.1:3101";
const api = process.env.API_BASE_URL ?? "http://127.0.0.1:4100/api/v1";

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
      amount = "41.25",
      expiresAt = new Date(Date.now() + 1800000);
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
        expiresAt,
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
    return {
      paymentId,
      orderNumber,
      providerReference,
      deadline: expiresAt.toISOString(),
    };
  } finally {
    await db.$disconnect();
  }
}

/** An expired synthetic test payment that then receives one signed, fully matching success. */
async function lateSuccess() {
  assertTestEnvironment(process.env);
  const secret = callbackSecret();
  const db = new PrismaClient();
  try {
    const { id: locationId, branchId } = await db.location.findUniqueOrThrow({
      where: { code: "NBO-SHOP" },
    });
    const suffix = randomUUID().replaceAll("-", "").slice(0, 24);
    const event: TestCallback = {
      eventId: randomUUID(),
      orderNumber: `HI-${suffix}`,
      paymentId: randomUUID(),
      attemptId: randomUUID(),
      providerReference: `test-${suffix}`,
      amount: "43.75",
      currency: "KES",
      status: "SUCCEEDED",
    };
    await db.order.create({
      data: {
        orderNumber: event.orderNumber,
        locationId,
        branchId,
        channel: "ONLINE",
        currency: event.currency,
        status: "PENDING_PAYMENT",
        paymentStatus: "PENDING",
        total: event.amount,
        subtotal: event.amount,
        contactName: "Hidden late contact",
        expiresAt: new Date(Date.now() - 1000),
        payments: {
          create: {
            id: event.paymentId,
            method: "TEST",
            status: "PENDING",
            currency: event.currency,
            amount: event.amount,
            attempts: {
              create: {
                id: event.attemptId,
                provider: "test",
                providerReference: event.providerReference,
              },
            },
          },
        },
      },
    });
    // Signed in the test process only, never in the browser or its trace.
    const response = await fetch(`${api}/webhooks/payments/test`, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: {
        "Content-Type": "application/json",
        "x-test-signature": signTestCallback(event, secret),
      },
      body: JSON.stringify(event),
    });
    expect(response.status).toBe(409);
    expect(
      await db.auditEvent.count({
        where: { action: lateSuccessAction, entityId: event.attemptId },
      }),
    ).toBe(1);
    expect(
      await db.paymentCallbackEvent.count({
        where: { attemptId: event.attemptId },
      }),
    ).toBe(0);
    return event;
  } finally {
    await db.$disconnect();
  }
}

test("manager closes by Nairobi date and reviews test payments and a late success exception without exposing lookups in URLs", async ({
  page,
}) => {
  test.setTimeout(180000);
  const { paymentId, orderNumber, providerReference, deadline } =
    await pendingPayment();
  const late = await lateSuccess();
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
  // The default business date is today in Nairobi, when the late success arrived.
  const exception = page
    .getByRole("region", { name: "Late success exceptions" })
    .locator("article")
    .filter({ hasText: late.providerReference });
  await expect(
    exception.getByRole("link", { name: late.orderNumber }),
  ).toBeVisible();
  await expect(exception).toContainText("Captured KES 0.00");
  await expect(
    exception.getByRole("group", { name: "Late success exception" }),
  ).toContainText("never a screenshot");
  await page.getByLabel("Business date (Nairobi)").fill("2001-02-03");
  await page.getByRole("button", { name: "View closing" }).click();
  await expect(page).toHaveURL(/payments\?date=2001-02-03$/);
  await expect(
    page.getByText("No tenders or approved refunds on this date."),
  ).toBeVisible();
  await expect(
    page.getByText("No late success exceptions on this date."),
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
  await field.fill(late.providerReference);
  await page.getByRole("button", { name: "Find payment" }).click();
  await expect(field).toHaveValue("");
  await expect(match).toContainText("Cancelled");
  await expect(
    match.getByRole("group", { name: "Late success exception" }),
  ).toContainText("Late success received");
  for (const hidden of ["Hidden synthetic contact", "Hidden late contact"])
    await expect(page.getByText(hidden)).toHaveCount(0);
  const lookups = [
    providerReference,
    paymentId,
    late.providerReference,
    late.paymentId,
  ];
  expect(urls.some((url) => lookups.some((v) => url.includes(v)))).toBe(false);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  // The late lookup replaced the details; reopen the original pending payment before following its order.
  await field.fill(providerReference);
  await page.getByRole("button", { name: "Find payment" }).click();
  await expect(field).toHaveValue("");
  await expect(match).toContainText("Pending");
  await expect(match).toContainText("KES 41.25");
  const original = match.getByRole("link", { name: orderNumber });
  await expect(original).toBeVisible();
  await original.click();
  await expect(
    page.getByRole("heading", { name: orderNumber, level: 1 }),
  ).toBeVisible({ timeout: 60000 });

  // The opening routine reads the persisted charges and stock-hold deadline.
  const summary = (label: string) =>
    page
      .locator("main dl > div")
      .filter({ has: page.getByText(label, { exact: true }) })
      .locator("dd");
  for (const [label, value] of [
    ["Items subtotal", "KES 41.25"],
    ["Discount", "KES 0.00"],
    ["Fulfilment fee", "KES 0.00"],
    ["Total", "KES 41.25"],
    ["Paid", "KES 0.00"],
    ["Refunded", "KES 0.00"],
    ["Balance", "KES 41.25"],
    ["Payment status", "Pending"],
  ] as const) {
    await expect(summary(label)).toHaveText(value);
  }
  await expect(summary("Tax")).toHaveCount(0);
  const hold = page.getByText(/^Stock hold ends/);
  await expect(hold).toContainText("(Nairobi)");
  await expect(hold.locator("time")).toHaveAttribute("datetime", deadline);

  await page.getByRole("link", { name: "Orders", exact: true }).click();
  const reference = page.getByLabel("Order or receipt reference"),
    status = page.getByLabel("Order status"),
    find = page.getByRole("button", { name: "Find reference" }),
    rows = page.locator("tbody tr");
  await reference.fill(orderNumber);
  await status.selectOption("PENDING_PAYMENT");
  await find.click();
  await expect(page).toHaveURL(/[?&]status=PENDING_PAYMENT(&|$)/);
  await expect(rows).toHaveCount(1);
  await expect(reference).toHaveValue(orderNumber);
  await expect(status).toHaveValue("PENDING_PAYMENT");
  const cells = rows.getByRole("cell");
  await expect(cells.nth(0)).toHaveText(orderNumber);
  await expect(cells.nth(3)).toContainText("Pending payment");
  await expect(cells.nth(3).locator("time")).toHaveAttribute(
    "datetime",
    deadline,
  );
  await expect(cells.nth(3)).toContainText("(Nairobi)");
  await expect(cells.nth(4)).toHaveText("Pending");
  await status.selectOption("CANCELLED");
  await find.click();
  await expect(page).toHaveURL(/[?&]status=CANCELLED(&|$)/);
  await expect(status).toHaveValue("CANCELLED");
  await expect(rows).toHaveCount(0);
  await expect(page.getByText("No matching order")).toBeVisible();
  await page.getByRole("link", { name: "Clear filters" }).click();
  await expect(page).toHaveURL(/\/orders$/);
  await expect(page.getByRole("link", { name: "Clear filters" })).toHaveCount(
    0,
  );
  await expect(reference).toHaveValue("");
  await expect(status).toHaveValue("");
  await expect(page.getByText("Hidden synthetic contact")).toHaveCount(0);
  expect(urls.some((url) => lookups.some((v) => url.includes(v)))).toBe(false);
});

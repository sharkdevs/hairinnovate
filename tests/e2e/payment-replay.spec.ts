import { randomInt, randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import {
  signTestCallback,
  type TestCallback,
} from "../../apps/api/src/commerce/rules";
import { callbackSecret } from "../../apps/api/src/commerce/shared";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { addAndOpenCart } from "./cart-steps";

test("duplicate test payment delivery confirms one checkout and posts stock once", async ({
  page,
}) => {
  test.setTimeout(180000);
  assertTestEnvironment(process.env);
  const secret = callbackSecret();
  const shopper = `Synthetic replay ${randomUUID()}`;
  await page.goto("http://127.0.0.1:3100/shop/sample-yaki-bundle");
  await addAndOpenCart(page);
  await expect(page.getByLabel("Quantity for SYN-BND-01")).toHaveValue("1");
  await page.getByRole("link", { name: "Continue to checkout" }).click();
  await page.getByLabel("Full name").fill(shopper);
  await page
    .getByLabel("Phone number")
    .fill(`+2547${randomInt(10000000, 99999999)}`);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Place test order" }).click();
  await expect(
    page.getByRole("heading", { name: "Order details" }),
  ).toBeVisible();
  const orderNumber = await page
    .getByRole("heading", { name: /^HI-/ })
    .innerText();
  const amount = (label: string) =>
    page
      .locator("dl > div")
      .filter({ has: page.getByText(label, { exact: true }) })
      .locator("dd");
  const total = await amount("Total").innerText();
  await expect(amount("Payment received")).toHaveText("KES 0.00");
  await expect(amount("Balance due")).toHaveText(total);
  await page.getByRole("button", { name: "Initiate test payment" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Test payment initiated",
  );

  const db = new PrismaClient();
  try {
    const attempts = await db.paymentAttempt.findMany({
      where: {
        provider: "test",
        status: "PENDING",
        payment: {
          method: "TEST",
          status: "PENDING",
          order: {
            orderNumber,
            contactName: shopper,
            channel: "ONLINE",
            status: "PENDING_PAYMENT",
          },
        },
      },
      include: { payment: true },
      take: 2,
    });
    expect(attempts.length).toBe(1);
    const { id: attemptId, providerReference, payment } = attempts[0]!;
    const event: TestCallback = {
      eventId: randomUUID(),
      orderNumber,
      attemptId,
      providerReference,
      paymentId: payment.id,
      amount: payment.amount.toFixed(2),
      currency: payment.currency,
      status: "SUCCEEDED",
    };
    // Keep the signed request in the test process, not in the browser or its trace.
    const body = JSON.stringify(event);
    const signature = signTestCallback(event, secret);
    for (let delivery = 0; delivery < 2; delivery++) {
      const response = await fetch(
        "http://127.0.0.1:4100/api/v1/webhooks/payments/test",
        {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(15000),
          headers: {
            "Content-Type": "application/json",
            "x-test-signature": signature,
          },
          body,
        },
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ received: true });
      await page.getByRole("link", { name: "Refresh status" }).click();
      await expect(
        page.getByRole("heading", { name: orderNumber }),
      ).toBeVisible();
      await expect(page.getByText("Confirmed", { exact: true })).toBeVisible();
      await expect(page.getByText("Succeeded", { exact: true })).toBeVisible();
      await expect(amount("Payment received")).toHaveText(total);
      await expect(amount("Balance due")).toHaveText("KES 0.00");
      await expect(
        page
          .getByRole("region", { name: "Order progress" })
          .getByText("Order: Confirmed", { exact: true }),
      ).toHaveCount(1);
    }

    const order = await db.order.findUniqueOrThrow({
      where: { id: payment.orderId },
      select: {
        status: true,
        paid: true,
        total: true,
        payments: {
          select: {
            id: true,
            status: true,
            captured: true,
            history: { where: { toStatus: "SUCCEEDED" }, select: { id: true } },
            attempts: { select: { id: true, status: true } },
          },
        },
        reservations: { select: { id: true, status: true, quantity: true } },
        history: { where: { toStatus: "CONFIRMED" }, select: { id: true } },
      },
    });
    expect(order.status).toBe("CONFIRMED");
    expect(order.history).toHaveLength(1);
    expect(order.paid.toFixed(2)).toBe(event.amount);
    expect(order.total.toFixed(2)).toBe(event.amount);
    expect(order.payments).toHaveLength(1);
    const tender = order.payments[0]!;
    expect(tender).toMatchObject({ id: payment.id, status: "SUCCEEDED" });
    expect(tender.captured.toFixed(2)).toBe(event.amount);
    expect(tender.history).toHaveLength(1);
    expect(tender.attempts).toEqual([{ id: attemptId, status: "SUCCEEDED" }]);
    expect(order.reservations).toHaveLength(1);
    const hold = order.reservations[0]!;
    expect(hold).toMatchObject({ status: "COMMITTED", quantity: 1 });
    expect(
      await db.inventoryMovement.findMany({
        where: { referenceId: hold.id, type: "SALE" },
        select: { referenceType: true, quantityDelta: true },
      }),
    ).toEqual([{ referenceType: "STOCK_RESERVATION", quantityDelta: -1 }]);
    expect(
      await db.paymentCallbackEvent.findMany({
        where: { attempt: { paymentId: payment.id } },
        select: { provider: true, eventId: true, attemptId: true },
      }),
    ).toEqual([{ provider: "test", eventId: event.eventId, attemptId }]);
    expect(
      await db.outboxEvent.findMany({
        where: {
          OR: [
            { type: "PaymentConfirmed", aggregateId: payment.id },
            { type: "OrderConfirmed", aggregateId: payment.orderId },
          ],
        },
        select: { type: true },
        orderBy: { type: "asc" },
      }),
    ).toEqual([{ type: "OrderConfirmed" }, { type: "PaymentConfirmed" }]);
  } finally {
    await db.$disconnect();
  }
});

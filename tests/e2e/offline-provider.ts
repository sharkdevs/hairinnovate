import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { signTestCallback } from "../../apps/api/src/commerce/rules";
import { assertTestEnvironment } from "../../scripts/test-environment";

/** Node-side test provider: find the actual pending intent; never create or modify one. */
export async function confirmOfflineIntent(orderNumber: string) {
  assertTestEnvironment(process.env);
  const api = new URL(
    process.env.API_BASE_URL ?? "http://127.0.0.1:4100/api/v1",
  );
  const secret = process.env.COMMERCE_TEST_CALLBACK_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error(
      "Offline callbacks require a private signing key for the disposable test environment.",
    );
  }
  const db = new PrismaClient();
  try {
    const attempt = await db.paymentAttempt.findFirstOrThrow({
      where: {
        provider: "test",
        status: "PENDING",
        payment: { method: "TEST", order: { orderNumber } },
      },
      select: {
        id: true,
        providerReference: true,
        payment: { select: { id: true, amount: true, currency: true } },
      },
    });
    const event = {
      eventId: randomUUID(),
      orderNumber,
      paymentId: attempt.payment.id,
      attemptId: attempt.id,
      providerReference: attempt.providerReference,
      currency: attempt.payment.currency,
      amount: attempt.payment.amount.toFixed(2),
      status: "SUCCEEDED" as const,
    };
    const response = await fetch(
      `${api.toString().replace(/\/$/, "")}/webhooks/payments/test`,
      {
        method: "POST",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          "x-test-signature": signTestCallback(event, secret),
        },
        body: JSON.stringify(event),
      },
    );
    if (!response.ok)
      throw new Error(
        `Offline provider event was not accepted (${response.status}).`,
      );
  } finally {
    await db.$disconnect();
  }
}

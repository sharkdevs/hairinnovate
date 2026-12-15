import { ForbiddenException } from "@nestjs/common";
import type { Order, PrismaClient } from "@prisma/client";
import { commitReservation, releaseReservation } from "../inventory/ledger";
import type { TestCallback } from "./rules";
import { fingerprint, validCallbackSignature } from "./rules";
import {
  callbackSecret,
  commerceTx,
  conflict,
  dbTime,
  event,
  fixed,
  guestOrder,
  lock,
  missing,
  once,
  paymentState,
  reference,
  state,
  type Tx,
} from "./shared";

export async function cancelUnpaid(
  tx: Tx,
  order: Order,
  expired: boolean,
  actorId?: string,
  reason?: string,
) {
  if (order.status !== "PENDING_PAYMENT" || !order.paid.isZero())
    throw conflict("Only an unpaid pending order can be cancelled");
  const holds = await tx.stockReservation.findMany({
    where: { orderId: order.id },
    orderBy: { variantId: "asc" },
  });
  for (const hold of holds) {
    if (hold.status === "COMMITTED")
      throw conflict("Stock was already sold; reconcile before cancellation");
    if (hold.status === "ACTIVE") {
      await releaseReservation(tx, hold.id, expired);
    }
  }
  const payments = await tx.payment.findMany({ where: { orderId: order.id } });
  const now = await dbTime(tx);
  for (const payment of payments) {
    if (!payment.captured.isZero())
      throw conflict("Captured tender cannot be cancelled");
    if (payment.status !== "CANCELLED")
      await paymentState(tx, payment, "CANCELLED", actorId);
    await tx.paymentAttempt.updateMany({
      where: { paymentId: payment.id, status: "PENDING" },
      data: { status: "CANCELLED", resolvedAt: now },
    });
  }
  await state(tx, order, "CANCELLED", actorId, reason ?? "Reservation expired");
  await tx.order.update({
    where: { id: order.id },
    data: { paymentStatus: "CANCELLED" },
  });
}

/** Call from the local worker. Bounded and restartable; state is rechecked after taking the order lock. */
export async function expireCommerceOrders(db: PrismaClient) {
  const candidates = await db.$queryRaw<{ id: string }[]>`
    SELECT id FROM "Order" WHERE status = 'PENDING_PAYMENT' AND "expiresAt" <= clock_timestamp()
    ORDER BY "expiresAt", id LIMIT 100`;
  let count = 0;
  for (const { id } of candidates) {
    const changed = await commerceTx(db, async (tx) => {
      await lock(tx, `order:${id}`);
      const order = await tx.order.findUniqueOrThrow({ where: { id } });
      if (
        order.status !== "PENDING_PAYMENT" ||
        !order.expiresAt ||
        order.expiresAt > (await dbTime(tx))
      )
        return false;
      await cancelUnpaid(tx, order, true);
      return true;
    });
    if (changed) count++;
  }
  return count;
}

export async function initiateTest(
  tx: Tx,
  orderNumber: string,
  token: string | undefined,
  key: string | undefined,
) {
  callbackSecret();
  const order = await guestOrder(tx, orderNumber, token, true);
  return once(tx, `initiate:${order.id}`, key, { orderNumber }, async () => {
    if (
      order.status !== "PENDING_PAYMENT" ||
      !order.expiresAt ||
      order.expiresAt <= (await dbTime(tx))
    ) {
      throw conflict("Order is not awaiting payment or has expired");
    }
    let payment = await tx.payment.findFirst({
      where: { orderId: order.id, method: "TEST" },
    });
    if (!payment) {
      payment = await tx.payment.create({
        data: {
          orderId: order.id,
          method: "TEST",
          amount: order.total,
          currency: order.currency,
          status: "PENDING",
          history: { create: { toStatus: "PENDING" } },
        },
      });
    }
    let attempt = await tx.paymentAttempt.findFirst({
      where: { paymentId: payment.id, status: "PENDING" },
    });
    if (!attempt) {
      if (payment.status === "FAILED")
        await paymentState(tx, payment, "PENDING");
      else if (payment.status !== "PENDING")
        throw conflict("Tender cannot be retried");
      attempt = await tx.paymentAttempt.create({
        data: {
          paymentId: payment.id,
          provider: "test",
          providerReference: reference("test"),
        },
      });
      await tx.order.update({
        where: { id: order.id },
        data: { paymentStatus: "PENDING" },
      });
      await event(tx, "PaymentInitiated", payment.id, {
        orderId: order.id,
        attemptId: attempt.id,
      });
    }
    return {
      paymentId: payment.id,
      attemptId: attempt.id,
      status: attempt.status,
      amount: fixed(payment.amount),
      currency: payment.currency,
    };
  });
}
export async function verifiedCallback(
  db: PrismaClient,
  provider: string,
  signature: string | undefined,
  input: TestCallback,
) {
  if (provider !== "test") throw missing();
  if (!validCallbackSignature(input, signature, callbackSecret()))
    throw new ForbiddenException("Invalid provider signature");
  const digest = fingerprint(input);
  const outcome = await commerceTx(db, async (tx) => {
    await lock(tx, `callback:${provider}:${input.eventId}`);
    const original = await tx.paymentCallbackEvent.findUnique({
      where: { provider_eventId: { provider, eventId: input.eventId } },
    });
    if (original) {
      if (digest !== original.digest)
        throw conflict("Conflicting event identifier");
      return "OK";
    }
    const entity = await tx.order.findUnique({
      where: { orderNumber: input.orderNumber },
      select: { id: true },
    });
    if (!entity) throw conflict("Callback references do not match");
    await lock(tx, `order:${entity.id}`);
    const order = await tx.order.findUniqueOrThrow({
      where: { id: entity.id },
    });
    const attempt = await tx.paymentAttempt.findUnique({
      where: { id: input.attemptId },
      include: { payment: true },
    });
    if (
      !attempt ||
      attempt.provider !== provider ||
      attempt.providerReference !== input.providerReference ||
      attempt.paymentId !== input.paymentId ||
      attempt.payment.orderId !== order.id ||
      attempt.payment.method !== "TEST" ||
      attempt.payment.currency !== input.currency ||
      order.currency !== input.currency ||
      fixed(attempt.payment.amount) !== input.amount ||
      fixed(order.total) !== input.amount
    ) {
      throw conflict("Callback references or amount do not match");
    }
    if (attempt.status !== input.status) {
      if (
        order.status !== "PENDING_PAYMENT" ||
        attempt.status !== "PENDING" ||
        attempt.payment.status !== "PENDING"
      ) {
        throw conflict("Terminal payment cannot transition");
      }
      const now = await dbTime(tx);
      if (!order.expiresAt || order.expiresAt <= now) {
        await cancelUnpaid(tx, order, true);
        return "EXPIRED";
      }
      if (input.status === "SUCCEEDED") {
        const [holds, items] = await Promise.all([
          tx.stockReservation.findMany({
            where: { orderId: order.id },
            orderBy: { variantId: "asc" },
          }),
          tx.orderItem.findMany({
            where: { orderId: order.id },
            orderBy: { variantId: "asc" },
          }),
        ]);
        if (
          !items.length ||
          holds.length !== items.length ||
          holds.some(
            (h, i) =>
              h.status !== "ACTIVE" ||
              h.variantId !== items[i]!.variantId ||
              h.quantity !== items[i]!.quantity ||
              h.locationId !== order.locationId,
          )
        ) {
          throw conflict("Stock holds do not match the order");
        }
        for (const h of holds) await commitReservation(tx, h.id);
        await tx.payment.update({
          where: { id: attempt.paymentId },
          data: { captured: attempt.payment.amount },
        });
        await tx.order.update({
          where: { id: order.id },
          data: { paid: order.total },
        });
        await state(tx, order, "CONFIRMED");
      }
      await paymentState(tx, attempt.payment, input.status);
      await tx.paymentAttempt.update({
        where: { id: attempt.id },
        data: { status: input.status, resolvedAt: now },
      });
      await tx.order.update({
        where: { id: order.id },
        data: { paymentStatus: input.status },
      });
      await event(
        tx,
        input.status === "SUCCEEDED" ? "PaymentConfirmed" : "PaymentFailed",
        attempt.paymentId,
        { orderId: order.id, attemptId: attempt.id },
      );
    }
    await tx.paymentCallbackEvent.create({
      data: { provider, eventId: input.eventId, attemptId: attempt.id, digest },
    });
    return "OK";
  });
  if (outcome === "EXPIRED") throw conflict("Order expired before settlement");
  return { received: true };
}

import type { Order, Prisma, PrismaClient } from "@prisma/client";
import { commitReservation, releaseReservation } from "../inventory/ledger";
import { paymentProvider } from "./payment-provider";
import { fingerprint, type TestCallback } from "./rules";
import {
  commerceTx,
  conflict,
  dbTime,
  event,
  fixed,
  guestOrder,
  lock,
  once,
  paymentState,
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

/** Append-only evidence of a verified, fully matching success received after expiry. It settles nothing. */
export const lateSuccessAction = "PAYMENT_LATE_SUCCESS_RECEIVED";
type CallbackAttempt = Prisma.PaymentAttemptGetPayload<{
  include: { payment: true };
}>;

// Only the reservation expiry cancels without a staff actor, and never after a capture.
async function cancelledByExpiry(
  tx: Tx,
  order: Order,
  attempt: CallbackAttempt,
) {
  return (
    order.status === "CANCELLED" &&
    attempt.status === "CANCELLED" &&
    attempt.payment.status === "CANCELLED" &&
    order.paid.isZero() &&
    attempt.payment.captured.isZero() &&
    !!order.expiresAt &&
    !!attempt.resolvedAt &&
    attempt.resolvedAt >= order.expiresAt &&
    (await tx.orderStatusHistory.count({
      where: { orderId: order.id, toStatus: "CANCELLED", actorId: null },
    })) > 0
  );
}

// Once per attempt: every delivery for the order already holds its lock, so this read-then-append cannot race.
async function recordLateSuccess(
  tx: Tx,
  attemptId: string,
  attemptState: "PENDING" | "CANCELLED",
) {
  const where = {
    action: lateSuccessAction,
    entityType: "PaymentAttempt",
    entityId: attemptId,
    actorId: null,
  };
  if (await tx.auditEvent.findFirst({ where, select: { id: true } })) return;
  await tx.auditEvent.create({ data: { ...where, details: { attemptState } } });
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
  const adapter = paymentProvider("test");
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
      where: { orderId: order.id, method: adapter.method },
    });
    if (!payment) {
      payment = await tx.payment.create({
        data: {
          orderId: order.id,
          method: adapter.method,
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
          ...adapter.initiate(),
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
  const adapter = paymentProvider(provider);
  adapter.verify(input, signature);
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
      attempt.payment.method !== adapter.method ||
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
        // Rejected either way; keep the evidence by committing before the conflict is raised.
        if (
          input.status === "SUCCEEDED" &&
          (await cancelledByExpiry(tx, order, attempt))
        ) {
          await recordLateSuccess(tx, attempt.id, "CANCELLED");
          return "TERMINAL";
        }
        throw conflict("Terminal payment cannot transition");
      }
      const now = await dbTime(tx);
      if (!order.expiresAt || order.expiresAt <= now) {
        await cancelUnpaid(tx, order, true);
        if (input.status === "SUCCEEDED" && order.expiresAt)
          await recordLateSuccess(tx, attempt.id, "PENDING");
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
  if (outcome === "TERMINAL")
    throw conflict("Terminal payment cannot transition");
  return { received: true };
}

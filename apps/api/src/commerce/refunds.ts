import { BadRequestException, ForbiddenException } from "@nestjs/common";
import type { Order } from "@prisma/client";
import { postMovement } from "../inventory/ledger";
import type { DecisionInput, RefundInput } from "./input";
import { cents } from "./rules";
import {
  audit,
  boundedMoney,
  conflict,
  event,
  fixed,
  missing,
  once,
  paymentState,
  requireStaff,
  requireTestMode,
  scopedOrder,
  state,
  type Staff,
  type Tx,
} from "./shared";

function requireRefundableOrder(order: Order, amount: string) {
  if (
    !order.paid.equals(order.total) ||
    ["PENDING_PAYMENT", "CANCELLED", "REFUNDED"].includes(order.status)
  ) {
    throw conflict(
      "Refunds require a settled order with no outstanding balance",
    );
  }
  if (
    order.status !== "COMPLETED" &&
    !order.refunded.plus(amount).equals(order.total)
  ) {
    throw conflict("Partial refunds require completed fulfilment");
  }
}

export async function requestReturn(
  tx: Tx,
  actor: Staff,
  paymentId: string,
  key: string | undefined,
  input: RefundInput,
) {
  requireTestMode();
  requireStaff(actor, "orders.manage");
  const payment = await tx.payment.findFirst({
    where: { id: paymentId, order: { branchId: actor.branchId! } },
    select: { orderId: true },
  });
  if (!payment) throw missing();
  const order = await scopedOrder(tx, actor, payment.orderId);
  return once(
    tx,
    `refund-request:${actor.id}:${paymentId}`,
    key,
    input,
    async () => {
      const p = await tx.payment.findUniqueOrThrow({
        where: { id: paymentId },
      });
      if (!["SUCCEEDED", "PARTIALLY_REFUNDED"].includes(p.status))
        throw conflict("Only captured payments can be refunded");
      requireRefundableOrder(order, input.amount);
      const pending = await tx.refund.aggregate({
        where: { paymentId, status: "REQUESTED" },
        _sum: { amount: true },
      });
      const allowed =
        cents(fixed(p.captured)) -
        cents(fixed(p.refunded)) -
        cents(pending._sum.amount?.toFixed(2) ?? "0");
      if (cents(input.amount) <= 0n || cents(input.amount) > allowed)
        throw conflict("Refund exceeds available captured funds");
      // Both amounts and quantities are held by open requests, including those on other tenders of this sale.
      for (const line of input.returns) {
        const item = await tx.orderItem.findFirst({
          where: { id: line.orderItemId, orderId: order.id },
          select: { quantity: true },
        });
        if (!item)
          throw new BadRequestException(
            "Return line does not belong to this order",
          );
        const prior = await tx.returnLine.aggregate({
          where: {
            orderItemId: line.orderItemId,
            refund: { status: { in: ["APPROVED", "REQUESTED"] } },
          },
          _sum: { quantity: true },
        });
        if (line.quantity + (prior._sum.quantity ?? 0) > item.quantity)
          throw conflict("Return exceeds sold quantity");
      }
      const refund = await tx.refund.create({
        data: {
          paymentId,
          amount: input.amount,
          currency: p.currency,
          reason: input.reason,
          requestedBy: actor.id,
          returns: { create: input.returns },
        },
      });
      await audit(tx, actor.id, "REFUND_REQUESTED", "Refund", refund.id, {
        paymentId,
        orderId: order.id,
        amount: fixed(refund.amount),
      });
      return {
        id: refund.id,
        paymentId,
        status: refund.status,
        amount: fixed(refund.amount),
        currency: p.currency,
      };
    },
  );
}
export async function decideReturn(
  tx: Tx,
  actor: Staff,
  id: string,
  key: string | undefined,
  input: DecisionInput,
) {
  requireTestMode();
  requireStaff(actor, "payments.refund");
  const entity = await tx.refund.findFirst({
    where: { id, payment: { order: { branchId: actor.branchId! } } },
    select: { payment: { select: { orderId: true } } },
  });
  if (!entity) throw missing();
  const order = await scopedOrder(tx, actor, entity.payment.orderId);
  return once(tx, `refund-decision:${actor.id}:${id}`, key, input, async () => {
    const refund = await tx.refund.findUniqueOrThrow({
      where: { id },
      include: { payment: true, returns: { include: { orderItem: true } } },
    });
    if (refund.requestedBy === actor.id)
      throw new ForbiddenException("An independent approver is required");
    if (refund.status !== "REQUESTED") throw conflict("Refund already decided");
    const payment = refund.payment;
    const final = input.decision;
    if (final === "APPROVED") {
      requireRefundableOrder(order, fixed(refund.amount));
      const next = cents(fixed(payment.refunded)) + cents(fixed(refund.amount)),
        captured = cents(fixed(payment.captured));
      if (
        !["SUCCEEDED", "PARTIALLY_REFUNDED"].includes(payment.status) ||
        next > captured ||
        refund.currency !== payment.currency ||
        order.currency !== refund.currency
      )
        throw conflict("Refund requires reconciliation");
      const totalRefunded =
        cents(fixed(order.refunded)) + cents(fixed(refund.amount));
      if (totalRefunded > cents(fixed(order.paid)))
        throw conflict("Refund exceeds paid order total");
      const status = next === captured ? "REFUNDED" : "PARTIALLY_REFUNDED";
      await paymentState(tx, payment, status, actor.id);
      await tx.payment.update({
        where: { id: payment.id },
        data: { refunded: boundedMoney(next) },
      });
      const fullyReversed = totalRefunded === cents(fixed(order.total));
      await tx.order.update({
        where: { id: order.id },
        data: {
          refunded: boundedMoney(totalRefunded),
          paymentStatus:
            totalRefunded === cents(fixed(order.paid))
              ? "REFUNDED"
              : "PARTIALLY_REFUNDED",
        },
      });
      if (fullyReversed)
        await state(tx, order, "REFUNDED", actor.id, input.reason);
      for (const line of refund.returns.sort((a, b) =>
        a.orderItem.variantId.localeCompare(b.orderItem.variantId),
      )) {
        if (line.disposition === "DISCARD") continue;
        await postMovement(tx, {
          variantId: line.orderItem.variantId,
          locationId: order.locationId,
          referenceId: line.id,
          type: line.disposition === "RESTOCK" ? "RETURN" : "RETURN_DAMAGED",
          quantityDelta: line.quantity,
          reason: "Approved return disposition",
          actorId: actor.id,
        });
      }
      await event(tx, "RefundRecorded", id, {
        orderId: order.id,
        paymentId: payment.id,
      });
    }
    await tx.refund.update({
      where: { id },
      data: {
        status: final,
        decidedBy: actor.id,
        decisionNote: input.reason,
        decidedAt: new Date(),
      },
    });
    await audit(tx, actor.id, `REFUND_${final}`, "Refund", id, {
      paymentId: payment.id,
      orderId: order.id,
      amount: fixed(refund.amount),
    });
    return {
      id,
      status: final,
      paymentId: payment.id,
      amount: fixed(refund.amount),
      currency: refund.currency,
    };
  });
}

import { BadRequestException } from "@nestjs/common";
import { scopedCustomer } from "../operations/db-helpers";
import { postMovement } from "../inventory/ledger";
import { priceLines } from "./checkout";
import type { SaleInput } from "./input";
import { cents } from "./rules";
import {
  audit,
  boundedMoney,
  conflict,
  event,
  fixed,
  location,
  once,
  reference,
  requireStaff,
  requireTestMode,
  scopedOrder,
  state,
  summary,
  type Staff,
  type Tx,
} from "./shared";

async function cash(
  tx: Tx,
  actor: Staff,
  orderId: string,
  amount: string,
  currency: string,
) {
  const payment = await tx.payment.create({
    data: {
      method: "CASH",
      orderId,
      amount,
      currency,
      status: "SUCCEEDED",
      captured: amount,
      actorId: actor.id,
      history: { create: { toStatus: "SUCCEEDED", actorId: actor.id } },
    },
  });
  await event(tx, "PaymentConfirmed", payment.id, { orderId, method: "CASH" });
  await audit(tx, actor.id, "POS_TENDER_RECORDED", "Payment", payment.id, {
    orderId,
    amount,
    currency,
  });
  return payment.id;
}
export async function sell(
  tx: Tx,
  actor: Staff,
  key: string | undefined,
  input: SaleInput,
) {
  requireTestMode();
  const branchId = requireStaff(actor, "sales.create");
  if (input.discount) requireStaff(actor, "discount.apply");
  return once(tx, `pos:${branchId}:${actor.id}`, key, input, async () => {
    const stock = await location(tx, branchId, input.locationId);
    if (input.customerId) await scopedCustomer(tx, actor, input.customerId);
    const trade =
      input.channel === "TRADE"
        ? { customerId: input.customerId!, branchId }
        : undefined;
    const { items, subtotal, currency } = await priceLines(
      tx,
      input.items,
      trade,
    );
    const discount = cents(input.discount?.amount ?? "0");
    const total = cents(subtotal) - discount,
      paid = cents(input.tender.amount);
    if (
      total <= 0n ||
      (input.discount && discount === 0n) ||
      paid <= 0n ||
      paid > total
    ) {
      throw new BadRequestException("Invalid discount or tender");
    }
    if (trade && (paid !== total || input.discount))
      throw conflict(
        "Trade orders require full approved pricing and settlement",
      );
    const complete = paid === total;
    const status = complete ? "COMPLETED" : "CONFIRMED";
    const receiptNumber = reference("RCT");
    const order = await tx.order.create({
      data: {
        orderNumber: reference("HI"),
        branchId,
        locationId: stock.id,
        customerId: input.customerId,
        channel: input.channel,
        actorId: actor.id,
        status,
        paymentStatus: complete ? "SUCCEEDED" : "PARTIALLY_PAID",
        subtotal,
        currency,
        total: boundedMoney(total),
        discountTotal: boundedMoney(discount),
        discountReason: input.discount?.reason,
        paid: boundedMoney(paid),
        items: { create: items },
        history: { create: { toStatus: status, actorId: actor.id } },
        fulfilment: { create: { method: "PICKUP" } },
        receipt: {
          create: {
            receiptNumber,
            amountPaid: boundedMoney(paid),
            balance: boundedMoney(total - paid),
            currency,
          },
        },
      },
    });
    for (const i of items) {
      await postMovement(tx, {
        variantId: i.variantId,
        locationId: stock.id,
        quantityDelta: -i.quantity,
        type: "SALE",
        reason: "Branch sale",
        referenceId: order.id,
        actorId: actor.id,
      });
    }
    const paymentId = await cash(
      tx,
      actor,
      order.id,
      boundedMoney(paid),
      currency,
    );
    if (input.discount)
      await audit(tx, actor.id, "SALE_DISCOUNT_APPLIED", "Order", order.id, {
        amount: boundedMoney(discount),
        reason: input.discount.reason,
      });
    await event(tx, "OrderCreated", order.id, {
      channel: input.channel,
      branchId,
    });
    return { ...summary(order), receiptNumber, paymentId };
  });
}
export async function addTender(
  tx: Tx,
  actor: Staff,
  id: string,
  key: string | undefined,
  input: { method: "CASH"; amount: string },
) {
  requireTestMode();
  requireStaff(actor, "sales.create");
  const order = await scopedOrder(tx, actor, id);
  return once(tx, `tender:${actor.id}:${id}`, key, input, async () => {
    if (
      order.channel !== "POS" ||
      order.status !== "CONFIRMED" ||
      order.paymentStatus !== "PARTIALLY_PAID"
    ) {
      throw conflict("Order is not awaiting a branch balance payment");
    }
    if (
      await tx.refund.count({
        where: { payment: { orderId: id }, status: "REQUESTED" },
      })
    )
      throw conflict("Refund review pending");
    const paid = cents(fixed(order.paid)) + cents(input.amount),
      total = cents(fixed(order.total));
    if (cents(input.amount) <= 0n || paid > total)
      throw new BadRequestException(
        "Tender exceeds the outstanding balance or is zero",
      );
    const paymentId = await cash(
      tx,
      actor,
      id,
      boundedMoney(cents(input.amount)),
      order.currency,
    );
    if (paid === total) await state(tx, order, "COMPLETED", actor.id);
    const changed = await tx.order.update({
      where: { id },
      data: {
        paid: boundedMoney(paid),
        paymentStatus: paid === total ? "SUCCEEDED" : "PARTIALLY_PAID",
      },
    });
    return { ...summary(changed), paymentId };
  });
}

import { BadRequestException } from "@nestjs/common";
import type { CounterQuote } from "@hair/contracts";
import { scopedCustomer } from "../operations/db-helpers";
import { available, postMovement } from "../inventory/ledger";
import { priceLines } from "./checkout";
import type { SaleInput, SaleQuoteInput } from "./input";
import { cents, fingerprint } from "./rules";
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

function saleBranch(actor: Staff, input: SaleQuoteInput) {
  const branchId = requireStaff(
    actor,
    "sales.create",
    "catalogue.read",
    "inventory.read",
  );
  if (input.channel === "TRADE") requireStaff(actor, "trade.manage");
  if (input.customerId) requireStaff(actor, "customers.manage");
  if (input.discount) requireStaff(actor, "discount.apply");
  return branchId;
}

async function priceSale(
  tx: Tx,
  actor: Staff,
  branchId: string,
  input: SaleQuoteInput,
) {
  const stock = await location(tx, branchId, input.locationId);
  if (input.customerId) await scopedCustomer(tx, actor, input.customerId);
  const trade = input.channel === "TRADE";
  if (trade && input.discount)
    throw conflict("Trade orders require full approved pricing and settlement");
  const { items, subtotal, currency } = await priceLines(
    tx,
    input.items,
    trade ? { customerId: input.customerId!, branchId } : undefined,
  );
  const discount = cents(input.discount?.amount ?? "0"),
    total = cents(subtotal) - discount,
    paid = cents(input.tender?.amount ?? "0");
  if (total <= 0n || (input.discount && discount === 0n))
    throw new BadRequestException(
      "Discount must be positive and less than the subtotal",
    );
  const balances = await tx.inventoryBalance.findMany({
    where: {
      locationId: stock.id,
      variantId: { in: items.map((i) => i.variantId) },
    },
    select: {
      variantId: true,
      onHand: true,
      reserved: true,
      unavailable: true,
    },
  });
  const units = new Map(balances.map((b) => [b.variantId, available(b)]));
  const lines = items.map(
    ({ variantId, sku, quantity, unitPrice, lineTotal }) => ({
      variantId,
      sku,
      quantity,
      unitPrice,
      lineTotal,
      available: units.get(variantId) ?? 0,
    }),
  );
  const insufficient = lines.some((i) => i.available < i.quantity);
  const issue = insufficient
    ? "Not enough available stock at this location."
    : paid > total
      ? "The tender exceeds the basket total."
      : trade && paid !== total
        ? "Trade orders require full approved pricing and settlement."
        : paid === 0n
          ? "Enter the test cash tender."
          : null;
  const quote: CounterQuote = {
    locationId: stock.id,
    currency,
    items: lines,
    subtotal,
    discount: boundedMoney(discount),
    total: boundedMoney(total),
    tender: boundedMoney(paid),
    balance: boundedMoney(paid > total ? 0n : total - paid),
    canSubmit: !issue,
    issue,
    pricingKey: fingerprint({
      locationId: stock.id,
      customerId: input.customerId,
      channel: input.channel,
      currency,
      items: lines.map(({ variantId, quantity, unitPrice }) => ({
        variantId,
        quantity,
        unitPrice,
      })),
      discount: boundedMoney(discount),
      paid: boundedMoney(paid),
    }),
  };
  return { quote, items, insufficient };
}
export async function quoteSale(tx: Tx, actor: Staff, input: SaleQuoteInput) {
  return (await priceSale(tx, actor, saleBranch(actor, input), input)).quote;
}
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
  const branchId = saleBranch(actor, input);
  return once(tx, `pos:${branchId}:${actor.id}`, key, input, async () => {
    const { items, quote, insufficient } = await priceSale(
      tx,
      actor,
      branchId,
      input,
    );
    if (input.expectedPricing && input.expectedPricing !== quote.pricingKey)
      throw conflict(
        "Basket pricing changed. Review the current quote before recording the sale.",
      );
    if (quote.issue) {
      if (insufficient || input.channel === "TRADE")
        throw conflict(quote.issue);
      throw new BadRequestException(quote.issue);
    }
    const {
      subtotal,
      total,
      tender: paid,
      discount,
      balance,
      currency,
      locationId,
    } = quote;
    const complete = paid === total;
    const status = complete ? "COMPLETED" : "CONFIRMED";
    const receiptNumber = reference("RCT");
    const order = await tx.order.create({
      data: {
        orderNumber: reference("HI"),
        branchId,
        locationId,
        customerId: input.customerId,
        channel: input.channel,
        actorId: actor.id,
        status,
        paymentStatus: complete ? "SUCCEEDED" : "PARTIALLY_PAID",
        subtotal,
        currency,
        total,
        discountTotal: discount,
        discountReason: input.discount?.reason,
        paid,
        items: { create: items },
        history: { create: { toStatus: status, actorId: actor.id } },
        fulfilment: { create: { method: "PICKUP" } },
        receipt: {
          create: {
            receiptNumber,
            amountPaid: paid,
            balance,
            currency,
          },
        },
      },
    });
    for (const i of items) {
      await postMovement(tx, {
        variantId: i.variantId,
        locationId,
        quantityDelta: -i.quantity,
        type: "SALE",
        reason: "Branch sale",
        referenceId: order.id,
        actorId: actor.id,
      });
    }
    const paymentId = await cash(tx, actor, order.id, paid, currency);
    if (input.discount)
      await audit(tx, actor.id, "SALE_DISCOUNT_APPLIED", "Order", order.id, {
        amount: discount,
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

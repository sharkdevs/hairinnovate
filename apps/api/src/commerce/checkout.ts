import {
  BadRequestException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { randomBytes, randomUUID } from "node:crypto";
import { reserve } from "../inventory/ledger";
import { matchContact } from "../operations/db-helpers";
import { tradeLinePrice } from "../operations/trade-pricing";
import { type CheckoutInput } from "./input";
import {
  capabilityHash,
  cents,
  matchesCapability,
  moneyPattern,
  orderCapability,
} from "./rules";
import {
  boundedMoney,
  conflict,
  dbTime,
  event,
  fixed,
  location,
  lock,
  missing,
  once,
  reference,
  requireTestMode,
  type Tx,
} from "./shared";

type Line = { variantId: string; quantity: number };
export async function priceLines(
  tx: Tx,
  lines: Line[],
  trade?: { customerId: string; branchId: string },
  showUnavailable = false,
) {
  const variants = await tx.productVariant.findMany({
    where: {
      id: { in: lines.map((l) => l.variantId) },
      active: true,
      product: {
        published: true,
        archived: false,
        category: { archived: false },
      },
    },
    select: { id: true, sku: true, price: true, currency: true },
  });
  const map = new Map(variants.map((v) => [v.id, v]));
  let subtotal = 0n;
  const items = [];
  const unavailableItems = [];
  for (const { variantId, quantity } of [...lines].sort((a, b) =>
    a.variantId.localeCompare(b.variantId),
  )) {
    const variant = map.get(variantId);
    if (!variant || variant.currency !== "KES" || variant.price.lte(0)) {
      if (!showUnavailable) throw conflict("An item is no longer available");
      unavailableItems.push({ variantId, quantity });
      continue;
    }
    const price = trade
      ? await tradeLinePrice(
          tx,
          trade.customerId,
          variantId,
          quantity,
          trade.branchId,
        )
      : { unitPrice: variant.price, currency: variant.currency };
    if (price.currency !== "KES" || price.unitPrice.lte(0))
      throw conflict("Variant price is unavailable for pilot sales");
    const unitPrice = fixed(price.unitPrice);
    const value = cents(unitPrice) * BigInt(quantity);
    subtotal += value;
    items.push({
      variantId,
      quantity,
      sku: variant.sku,
      unitPrice,
      lineTotal: boundedMoney(value),
    });
  }
  return {
    items,
    unavailableItems,
    subtotal: boundedMoney(subtotal),
    currency: "KES",
  };
}
export async function newCart(tx: Tx) {
  const cartToken = randomBytes(32).toString("base64url");
  const cart = await tx.cart.create({
    data: { tokenHash: capabilityHash(cartToken) },
  });
  return {
    id: cart.id,
    cartToken,
    items: [],
    unavailableItems: [],
    subtotal: "0.00",
    currency: "KES",
  };
}
async function authenticateCart(
  tx: Tx,
  id: string,
  token: string | undefined,
  write = false,
) {
  if (write) await lock(tx, `cart:${id}`);
  const cart = await tx.cart.findUnique({
    where: { id },
    select: { tokenHash: true, order: { select: { id: true } } },
  });
  if (!cart || !matchesCapability(token, cart.tokenHash)) throw missing();
  return cart;
}
async function cartContents(
  tx: Tx,
  cartId: string,
  trade?: { customerId: string; branchId: string },
  showUnavailable = false,
) {
  const lines = await tx.cartItem.findMany({
    where: { cartId },
    select: { variantId: true, quantity: true },
  });
  return {
    id: cartId,
    ...(await priceLines(tx, lines, trade, showUnavailable)),
  };
}
export async function viewCart(
  tx: Tx,
  cartId: string,
  token: string | undefined,
  buyerId?: string,
) {
  await authenticateCart(tx, cartId, token);
  const trade = buyerId
    ? { customerId: buyerId, branchId: (await location(tx)).branchId }
    : undefined;
  return cartContents(tx, cartId, trade, true);
}
export async function setCartItem(
  tx: Tx,
  cartId: string,
  token: string | undefined,
  line: Line,
) {
  const cart = await authenticateCart(tx, cartId, token, true);
  if (cart.order) throw conflict("Cart has already been checked out");
  const key = { cartId, variantId: line.variantId };
  if (line.quantity === 0) await tx.cartItem.deleteMany({ where: key });
  else {
    const existing = await tx.cartItem.findUnique({
      where: { cartId_variantId: key },
      select: { id: true },
    });
    if (!existing && (await tx.cartItem.count({ where: { cartId } })) >= 50)
      throw conflict("Cart line limit reached");
    await priceLines(tx, [line]);
    await tx.cartItem.upsert({
      where: { cartId_variantId: key },
      create: { ...line, cartId },
      update: { quantity: line.quantity },
    });
  }
  return cartContents(tx, cartId, undefined, true);
}
function testDeliveryFee(input: CheckoutInput) {
  if (input.fulfilment.method === "PICKUP") return "0.00";
  const value = process.env.COMMERCE_TEST_DELIVERY_FEE_KES;
  if (!value || !moneyPattern.test(value))
    throw new ServiceUnavailableException("No test delivery fee configured");
  return boundedMoney(cents(value));
}
export async function placeOrder(
  tx: Tx,
  token: string | undefined,
  key: string | undefined,
  input: CheckoutInput,
  buyerId?: string,
) {
  requireTestMode();
  const cart = await authenticateCart(tx, input.cartId, token, true);
  const result = await once(
    tx,
    `checkout:${input.cartId}`,
    key,
    { input, buyerId },
    async () => {
      if (cart.order) throw conflict("Cart has already been checked out");
      const stock = await location(tx);
      const { items, subtotal, currency } = await cartContents(
        tx,
        input.cartId,
        buyerId ? { customerId: buyerId, branchId: stock.branchId } : undefined,
      );
      if (!items.length) throw new BadRequestException("Cart is empty");
      const customer = buyerId
        ? { id: buyerId }
        : await matchContact(tx, stock.branchId, input.customer, "GUEST");
      const id = randomUUID(),
        orderNumber = reference("HI");
      const minutes = Number(process.env.COMMERCE_HOLD_MINUTES ?? "15");
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 60)
        throw new ServiceUnavailableException("Invalid reservation duration");
      const expiresAt = new Date(
        (await dbTime(tx)).getTime() + minutes * 60_000,
      );
      const deliveryFee = testDeliveryFee(input);
      const total = boundedMoney(cents(subtotal) + cents(deliveryFee));
      const order = await tx.order.create({
        data: {
          id,
          orderNumber,
          cartId: input.cartId,
          lookupTokenHash: capabilityHash(orderCapability(token!, id)),
          customerId: customer.id,
          contactName: input.customer.name,
          contactPhone: input.customer.phone,
          ...input.attribution,
          branchId: stock.branchId,
          locationId: stock.id,
          channel: buyerId ? "TRADE" : "ONLINE",
          status: "PENDING_PAYMENT",
          currency,
          subtotal,
          deliveryFee,
          total,
          expiresAt,
          items: { create: items },
          history: { create: { toStatus: "PENDING_PAYMENT" } },
          fulfilment: { create: input.fulfilment },
        },
      });
      for (const item of items) {
        await reserve(tx, {
          variantId: item.variantId,
          locationId: stock.id,
          orderId: id,
          quantity: item.quantity,
          expiresAt,
        });
      }
      await event(tx, "OrderCreated", id, {
        channel: order.channel,
        branchId: order.branchId,
      });
      return {
        id,
        orderNumber,
        status: order.status,
        paymentStatus: order.paymentStatus,
        total,
        currency,
      };
    },
  );
  const { id, ...projection } = result;
  return { ...projection, lookupToken: orderCapability(token!, id) };
}

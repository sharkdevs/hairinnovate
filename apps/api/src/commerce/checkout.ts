import {
  BadRequestException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { randomBytes, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import type {
  CartLineChoice,
  CartStockLine,
  TradeLineIssue,
} from "@hair/contracts";
import { variantAttributes } from "@hair/validation";
import { sellable, visible } from "../catalogue/store-visibility";
import { available, reserve } from "../inventory/ledger";
import { matchContact } from "../operations/db-helpers";
import { tradeLinePrice, tradeLineTerms } from "../operations/trade-pricing";
import { campaignColumns } from "./campaign";
import { type CheckoutInput } from "./input";
import { catalogueSelection, purchasedSelection } from "./line-selection";
import {
  capabilityHash,
  cents,
  fingerprint,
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
    select: {
      id: true,
      sku: true,
      price: true,
      currency: true,
      attributes: true,
      product: {
        select: {
          name: true,
          media: {
            select: { url: true, alt: true },
            orderBy: [{ position: "asc" }, { id: "asc" }],
            take: 15,
          },
        },
      },
    },
  });
  const map = new Map(variants.map((v) => [v.id, v]));
  let subtotal = 0n;
  const items = [];
  const unavailableItems = [];
  const tradeIssues: TradeLineIssue[] = [];
  for (const { variantId, quantity } of [...lines].sort((a, b) =>
    a.variantId.localeCompare(b.variantId),
  )) {
    const variant = map.get(variantId);
    if (!variant || variant.currency !== "KES" || variant.price.lte(0)) {
      if (!showUnavailable) throw conflict("An item is no longer available");
      unavailableItems.push({ variantId, quantity });
      continue;
    }
    const selection = catalogueSelection(variant.product, variant.attributes);
    let price: { unitPrice: Prisma.Decimal; currency: string } = {
      unitPrice: variant.price,
      currency: variant.currency,
    };
    if (trade && showUnavailable) {
      // A bag review explains each line to its own buyer instead of failing the whole quote.
      const terms = await tradeLineTerms(
        tx,
        trade.customerId,
        variantId,
        trade.branchId,
      );
      const line = { variantId, sku: variant.sku, selection, quantity };
      if (!terms || terms.currency !== "KES" || terms.unitPrice.lte(0)) {
        tradeIssues.push({ ...line, reason: "NO_TRADE_PRICE" });
        continue;
      }
      if (quantity < terms.minimum) {
        tradeIssues.push({
          ...line,
          reason: "BELOW_MINIMUM",
          minimum: terms.minimum,
          unitPrice: fixed(terms.unitPrice),
        });
        continue;
      }
      price = terms;
    } else if (trade)
      price = await tradeLinePrice(
        tx,
        trade.customerId,
        variantId,
        quantity,
        trade.branchId,
      );
    if (price.currency !== "KES" || price.unitPrice.lte(0))
      throw conflict("Variant price is unavailable for pilot sales");
    const unitPrice = fixed(price.unitPrice);
    const value = cents(unitPrice) * BigInt(quantity);
    subtotal += value;
    items.push({
      variantId,
      quantity,
      sku: variant.sku,
      selection,
      unitPrice,
      lineTotal: boundedMoney(value),
    });
  }
  return {
    items,
    unavailableItems,
    ...(trade && showUnavailable ? { tradeIssues } : {}),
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
  const cart = await authenticateCart(tx, cartId, token);
  const stock = await location(tx);
  const trade = buyerId
    ? { customerId: buyerId, branchId: stock.branchId }
    : undefined;
  const contents = await cartContents(tx, cartId, trade, true);
  return {
    ...contents,
    // Only that an order exists for this bag; never which one. The bag holder retrieves it by an exact checkout retry.
    submitted: !!cart.order,
    stock: await lineStock(tx, stock.id, [
      ...contents.items,
      ...(contents.tradeIssues ?? []),
    ]),
    // Retail options only: a trade view prices by account terms, so it never offers a retail-priced switch.
    ...(trade
      ? {}
      : { choices: await lineChoices(tx, stock.id, contents.items) }),
    review: checkoutOptions(cartId, stock.id, buyerId, contents),
  };
}
/** The header badge's piece count: the same lines the cart view lists, without pricing them or reading stock. */
export async function cartUnitCount(
  tx: Tx,
  cartId: string,
  token: string | undefined,
) {
  const cart = await authenticateCart(tx, cartId, token);
  const { _sum } = await tx.cartItem.aggregate({
    where: { cartId },
    _sum: { quantity: true },
  });
  return { units: _sum.quantity ?? 0, submitted: !!cart.order };
} // Advisory only: checkout still reserves atomically, and the review key never includes these counts.
async function lineStock(
  tx: Tx,
  locationId: string,
  lines: { variantId: string }[],
): Promise<CartStockLine[]> {
  const balances = await tx.inventoryBalance.findMany({
    where: { locationId, variantId: { in: lines.map((l) => l.variantId) } },
    select: {
      variantId: true,
      onHand: true,
      reserved: true,
      unavailable: true,
    },
  });
  const units = new Map(
    balances.map((b) => [b.variantId, Math.max(0, available(b))]),
  );
  return lines.map(({ variantId }) => ({
    variantId,
    available: units.get(variantId) ?? 0,
  }));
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
async function openCart(tx: Tx, cartId: string, token: string | undefined) {
  const cart = await authenticateCart(tx, cartId, token, true);
  if (cart.order) throw conflict("Cart has already been checked out");
}
/** Adds units to a line under the cart lock, so concurrent additions are never lost. */
export async function addCartItem(
  tx: Tx,
  cartId: string,
  token: string | undefined,
  line: Line,
) {
  await openCart(tx, cartId, token);
  const key = { cartId, variantId: line.variantId };
  const existing = await tx.cartItem.findUnique({
    where: { cartId_variantId: key },
    select: { quantity: true },
  });
  if (!existing && (await tx.cartItem.count({ where: { cartId } })) >= 50)
    throw conflict("Cart line limit reached");
  const quantity = (existing?.quantity ?? 0) + line.quantity;
  if (quantity > 1000) throw conflict("Cart quantity limit reached");
  await priceLines(tx, [{ variantId: line.variantId, quantity }]);
  await tx.cartItem.upsert({
    where: { cartId_variantId: key },
    create: { ...key, quantity },
    update: { quantity },
  });
  return cartContents(tx, cartId, undefined, true);
}
/**
 * Moves a line to another sellable option of the same product that has stock for the whole moved quantity. The caller
 * states the quantity it saw, so an edit from another window is reported instead of overwritten; an existing line
 * for the new option is merged.
 */
export async function changeCartOption(
  tx: Tx,
  cartId: string,
  token: string | undefined,
  change: Line & { toVariantId: string },
) {
  await openCart(tx, cartId, token);
  const from = { cartId, variantId: change.variantId };
  const line = await tx.cartItem.findUnique({
    where: { cartId_variantId: from },
    select: { quantity: true, variant: { select: { productId: true } } },
  });
  if (!line || line.quantity !== change.quantity)
    throw conflict("The cart line changed");
  if (change.toVariantId === change.variantId)
    return cartContents(tx, cartId, undefined, true);
  const target = await tx.productVariant.findFirst({
    where: {
      id: change.toVariantId,
      productId: line.variant.productId,
      ...sellable,
      product: visible,
    },
    select: {
      id: true,
      balances: {
        where: { locationId: (await location(tx)).id },
        select: { onHand: true, reserved: true, unavailable: true },
      },
    },
  });
  if (!target) throw conflict("That option is not available for this item");
  const to = { cartId, variantId: target.id };
  const merged =
    ((
      await tx.cartItem.findUnique({
        where: { cartId_variantId: to },
        select: { quantity: true },
      })
    )?.quantity ?? 0) + line.quantity;
  if (merged > 1000) throw conflict("Cart quantity limit reached");
  // A switch never creates a line the shop can't supply; the shopper keeps the original option instead.
  const units = target.balances[0] ? available(target.balances[0]) : 0;
  if (units < merged) throw conflict("Not enough stock of that option");
  await priceLines(tx, [{ variantId: target.id, quantity: merged }]);
  await tx.cartItem.delete({ where: { cartId_variantId: from } });
  await tx.cartItem.upsert({
    where: { cartId_variantId: to },
    create: { ...to, quantity: merged },
    update: { quantity: merged },
  });
  return cartContents(tx, cartId, undefined, true);
}
/** The sellable options of each line's product, when there is more than one to choose from. */
async function lineChoices(
  tx: Tx,
  locationId: string,
  lines: { variantId: string }[],
): Promise<CartLineChoice[]> {
  if (!lines.length) return [];
  const owners = await tx.productVariant.findMany({
    where: { id: { in: lines.map((l) => l.variantId) } },
    select: { id: true, productId: true },
  });
  const options = await tx.productVariant.findMany({
    where: {
      productId: { in: [...new Set(owners.map((o) => o.productId))] },
      ...sellable,
      product: visible,
    },
    orderBy: { sku: "asc" },
    select: {
      id: true,
      sku: true,
      price: true,
      currency: true,
      attributes: true,
      productId: true,
      balances: {
        where: { locationId },
        select: { onHand: true, reserved: true, unavailable: true },
      },
    },
  });
  const product = new Map(owners.map((o) => [o.id, o.productId]));
  return lines.flatMap(({ variantId }) => {
    const choices = options.filter(
      (o) => o.productId === product.get(variantId),
    );
    if (choices.length < 2 || !choices.some((o) => o.id === variantId))
      return [];
    return [
      {
        variantId,
        options: choices.map((o) => ({
          id: o.id,
          sku: o.sku,
          attributes: variantAttributes.safeParse(o.attributes).data ?? {},
          price: fixed(o.price),
          currency: o.currency,
          available: Math.max(0, o.balances[0] ? available(o.balances[0]) : 0),
        })),
      },
    ];
  });
}

/** Merge a previous selection, never silently replace or accumulate existing units. */
export async function repeatSelection(
  tx: Tx,
  buyerId: string,
  orderNumber: string,
  cartId: string,
  token: string | undefined,
) {
  const cart = await authenticateCart(tx, cartId, token, true);
  if (cart.order) throw conflict("Cart has already been checked out");
  const prior = await tx.order.findFirst({
    where: { orderNumber, verifiedBuyerId: buyerId },
    select: {
      items: {
        select: { variantId: true, sku: true, selection: true, quantity: true },
      },
    },
  });
  if (!prior?.items.length) throw missing();
  const existing = await tx.cartItem.findMany({
    where: { cartId },
    select: { variantId: true, quantity: true },
  });
  const units = new Map(existing.map((i) => [i.variantId, i.quantity]));
  const lines = prior.items.map(({ variantId, quantity }) => {
    const next = Math.max(quantity, units.get(variantId) ?? 0);
    if (next < 1 || next > 1000) throw conflict("Cart quantity limit reached");
    units.set(variantId, next);
    return { variantId, quantity: next };
  });
  if (units.size > 50) throw conflict("Cart line limit reached");
  const locationId = (await location(tx)).id;
  const merged = await priceLines(
    tx,
    Array.from(units, ([variantId, quantity]) => ({ variantId, quantity })),
    undefined,
    true,
  );
  // The next cart read must be able to represent the whole subtotal and each offered total.
  checkoutOptions(cartId, locationId, undefined, merged);
  const current = new Map(merged.items.map((i) => [i.variantId, i]));
  for (const saved of prior.items) {
    const item = current.get(saved.variantId);
    const selection = purchasedSelection(saved.selection);
    if (
      !item ||
      !selection ||
      saved.sku !== item.sku ||
      fingerprint(selection.attributes) !==
        fingerprint(item.selection.attributes)
    )
      throw conflict("An option has changed");
  }
  const stock = await lineStock(tx, locationId, lines);
  if (stock.some((s) => s.available < units.get(s.variantId)!))
    throw conflict("Insufficient stock for this selection");
  for (const line of lines) {
    await tx.cartItem.upsert({
      where: { cartId_variantId: { cartId, variantId: line.variantId } },
      create: { cartId, ...line },
      update: { quantity: line.quantity },
    });
  }
}
function checkoutOptions(
  cartId: string,
  locationId: string,
  buyerId: string | undefined,
  {
    items,
    subtotal,
    currency,
  }: Pick<
    Awaited<ReturnType<typeof priceLines>>,
    "items" | "subtotal" | "currency"
  >,
) {
  const value = process.env.COMMERCE_TEST_DELIVERY_FEE_KES;
  if (value && !moneyPattern.test(value))
    throw new ServiceUnavailableException(
      "Invalid test delivery fee configuration",
    );
  const option = (method: "PICKUP" | "DELIVERY", fee: string) => ({
    fee,
    total: boundedMoney(cents(subtotal) + cents(fee)),
    key: fingerprint({
      cartId,
      buyerId,
      locationId,
      items,
      currency,
      method,
      fee,
    }),
  });
  return {
    PICKUP: option("PICKUP", "0.00"),
    DELIVERY: value ? option("DELIVERY", boundedMoney(cents(value))) : null,
  };
}
export async function placeOrder(
  tx: Tx,
  token: string | undefined,
  key: string | undefined,
  input: CheckoutInput,
  buyer?:
    | { id: string; channel: "TRADE" }
    | { id: string; channel: "ONLINE"; accountKey: string },
) {
  requireTestMode();
  const cart = await authenticateCart(tx, input.cartId, token, true);
  // Retain existing guest and trade review keys and replay digests.
  const buyerId = buyer?.channel === "TRADE" ? buyer.id : undefined;
  const result = await once(
    tx,
    `checkout:${input.cartId}`,
    key,
    buyer?.channel === "ONLINE"
      ? { input: { ...input, customer: undefined }, buyer }
      : { input, buyerId },
    async () => {
      if (cart.order) throw conflict("Cart has already been checked out");
      if (
        buyer?.channel === "ONLINE" &&
        buyer.accountKey !== fingerprint({ id: buyer.id, ...input.customer })
      )
        throw conflict("Review the current account details");
      const stock = await location(tx);
      const { items, subtotal, currency } = await cartContents(
        tx,
        input.cartId,
        buyerId ? { customerId: buyerId, branchId: stock.branchId } : undefined,
      );
      if (!items.length) throw new BadRequestException("Cart is empty");
      const option = checkoutOptions(input.cartId, stock.id, buyerId, {
        items,
        subtotal,
        currency,
      })[input.fulfilment.method];
      if (!option || input.reviewKey !== option.key)
        throw conflict(
          "Checkout changed. Review the current basket and fulfilment terms again.",
        );
      const { fee: deliveryFee, total } = option;
      const customer = buyer
        ? { id: buyer.id }
        : await matchContact(tx, stock.branchId, input.customer, "GUEST");
      const id = randomUUID(),
        orderNumber = reference("HI");
      const minutes = Number(process.env.COMMERCE_HOLD_MINUTES ?? "15");
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 60)
        throw new ServiceUnavailableException("Invalid reservation duration");
      const expiresAt = new Date(
        (await dbTime(tx)).getTime() + minutes * 60_000,
      );
      const order = await tx.order.create({
        data: {
          id,
          orderNumber,
          cartId: input.cartId,
          lookupTokenHash: capabilityHash(orderCapability(token!, id)),
          customerId: customer.id,
          verifiedBuyerId: buyer?.id,
          contactName: input.customer.name,
          contactPhone: input.customer.phone,
          ...campaignColumns(input.attribution),
          branchId: stock.branchId,
          locationId: stock.id,
          channel: buyer?.channel ?? "ONLINE",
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

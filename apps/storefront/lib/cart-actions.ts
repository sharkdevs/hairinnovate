"use server";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { campaignCookie, campaignTags } from "./attribution";
import {
  api,
  capability,
  forget,
  problem,
  saveCapability,
  segment,
  ShopError,
  text,
  type Cart,
  type Order,
} from "./api";
import {
  readCheckout,
  stockIssues,
  stockMessage,
  type CheckoutState,
} from "./bag-review";
import type { Result } from "@hair/ui/forms";

function qty(form: FormData) {
  const s = text(form, "quantity", 3);
  return /^\d{1,3}$/.test(s) ? Number(s) : -1;
}
export async function addToCart(_: Result, form: FormData): Promise<Result> {
  const variantId = text(form, "variantId", 100),
    quantity = qty(form);
  if (!variantId || quantity < 1)
    return { error: "Choose an available option and a positive quantity." };
  try {
    let c = await capability("bag");
    if (!c) {
      const newCart = await api<Cart & { cartToken: string }>(
        "carts",
        "POST",
        {},
      );
      await saveCapability("bag", newCart.id, newCart.cartToken);
      c = { id: newCart.id, token: newCart.cartToken };
    }
    const path = `carts/${segment(c.id)}`,
      headers = { "X-Cart-Token": c.token };
    const bag = await api<Cart>(path, "GET", undefined, headers);
    const current =
      bag.items.find((i) => i.variantId === variantId)?.quantity ?? 0;
    await api(
      `${path}/items`,
      "POST",
      { variantId, quantity: quantity + current },
      headers,
    );
  } catch (e) {
    return { error: problem(e) };
  }
  redirect("/cart");
}
export async function updateBag(
  variantId: string,
  _: Result,
  form: FormData,
): Promise<Result> {
  const quantity = qty(form),
    c = await capability("bag");
  if (!c) return { error: "Your bag has expired. Add the item again." };
  if (quantity < 0)
    return { error: "Enter a whole number from 0 to 999. 0 removes the item." };
  try {
    await api(
      `carts/${segment(c.id)}/items`,
      "POST",
      { variantId, quantity },
      { "X-Cart-Token": c.token },
    );
  } catch (e) {
    return { error: problem(e) };
  }
  redirect(form.get("returnTo") === "trade" ? "/checkout/trade" : "/cart");
}
export async function startCheckout(
  _: CheckoutState,
  form: FormData,
): Promise<CheckoutState> {
  return checkout(false, form);
}
export async function tradeCheckout(
  _: CheckoutState,
  form: FormData,
): Promise<CheckoutState> {
  return checkout(true, form);
}
async function checkout(
  trade: boolean,
  form: FormData,
): Promise<CheckoutState> {
  const { values, errors, reviewKey } = readCheckout((k) => form.get(k), trade);
  const bag = await capability("bag"),
    buyer = trade ? await capability("buyer") : null;
  if (!bag || (trade && !buyer))
    return {
      values,
      error: trade
        ? "Sign in to your customer account again to place a trade order."
        : "Your bag has expired. Return to the catalogue and add your items again.",
    };
  if (Object.keys(errors).length)
    return {
      values,
      errors,
      error: "Check the highlighted details. Nothing has been ordered yet.",
    };
  const { name, phone, method, address } = values;
  const headers = {
    "X-Cart-Token": bag.token,
    ...(buyer ? { Authorization: `Bearer ${buyer.token}` } : {}),
  };
  try {
    let attribution;
    const raw = (await cookies()).get(campaignCookie)?.value;
    if (raw)
      try {
        const parsed = JSON.parse(raw);
        attribution = campaignTags((k) => parsed?.[k]);
      } catch {
        /* Ignore malformed optional tags. */
      }
    const order = await api<Order & { lookupToken: string }>(
      trade ? "checkout/trade" : "checkout",
      "POST",
      {
        cartId: bag.id,
        reviewKey,
        ...(trade ? {} : { customer: { name, phone } }),
        fulfilment: { method, ...(method === "DELIVERY" ? { address } : {}) },
        paymentMethod: "TEST",
        attribution,
      },
      { ...headers, "Idempotency-Key": bag.id },
    );
    await saveCapability("order", order.orderNumber, order.lookupToken);
    await forget("bag");
  } catch (e) {
    return {
      values,
      error:
        e instanceof ShopError && e.status === 409
          ? await explainConflict(trade, bag.id, headers)
          : problem(e),
    };
  }
  redirect("/track");
}
// Re-read the bag to say what changed. The order was not placed and the bag is unchanged.
async function explainConflict(
  trade: boolean,
  id: string,
  headers: Record<string, string>,
) {
  const changed =
    "Your bag, prices or fulfilment terms changed since this page loaded. Nothing was ordered. Review the updated bag and confirm the new total again.";
  try {
    const current = await api<Cart>(
      `carts/${segment(id)}${trade ? "/trade" : ""}`,
      "GET",
      undefined,
      headers,
    );
    const [short] = stockIssues(current);
    if (current.unavailableItems?.length)
      return "An item in your bag is no longer available. Nothing was ordered and your bag is saved: review it to remove that item.";
    if (short)
      return `Stock changed while you were checking out. ${stockMessage(short)} Nothing was ordered: review your updated bag.`;
    if (current.tradeIssues?.length)
      return "Your trade quote changed. Nothing was ordered: review the updated bag and trade quote.";
  } catch {
    /* Fall back to the general review message. */
  }
  return changed;
}
export async function openOrder(_: Result, form: FormData): Promise<Result> {
  const id = text(form, "number", 120),
    token = text(form, "code", 512);
  if (!id || !token)
    return { error: "Enter both your order reference and access code." };
  try {
    await api(`orders/${segment(id)}`, "GET", undefined, {
      "X-Order-Token": token,
    });
    await saveCapability("order", id, token);
  } catch (e) {
    return { error: problem(e) };
  }
  redirect("/track");
}
export async function closeOrder() {
  await forget("order");
  redirect("/track");
}
export async function startPayment(key: string, _: Result): Promise<Result> {
  const order = await capability("order");
  if (!order) return { error: "Open your order first." };
  try {
    await api(
      "payments/initiate",
      "POST",
      { orderNumber: order.id },
      { "X-Order-Token": order.token, "Idempotency-Key": key },
    );
  } catch (e) {
    return { error: problem(e) };
  }
  return {
    message:
      "Test payment initiated. Give the local pilot operator your order reference, not your private code. Refresh after they run the simulation. No money moves.",
  };
}

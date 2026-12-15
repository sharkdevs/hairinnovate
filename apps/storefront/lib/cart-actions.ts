"use server";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { campaignCookie, storedCampaign } from "./attribution";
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
import { readCheckout, type CheckoutState } from "./bag-review";
import {
  bagNotOpen,
  conflictOutcome,
  unknownOutcome,
} from "./checkout-outcome";
import { addedQuantity, parseBagQuantity } from "./bag-quantity";
import { paymentProblem } from "./payment-step";
import type { Result } from "@hair/ui/forms";

function qty(form: FormData) {
  return parseBagQuantity(text(form, "quantity", 4)) ?? -1;
}
export async function addToCart(_: Result, form: FormData): Promise<Result> {
  const variantId = text(form, "variantId", 100),
    quantity = qty(form);
  if (!variantId) return { error: "Choose an available option." };
  if (quantity < 1)
    return { error: "Enter a whole number from 1 to 1,000 to add." };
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
    // A bag with an order never changes; the bag page explains it and offers a new bag.
    if (!bag.submitted) {
      const current =
        bag.items.find((i) => i.variantId === variantId)?.quantity ?? 0;
      const next = addedQuantity(current, quantity);
      if ("error" in next) return next;
      await api(
        `${path}/items`,
        "POST",
        { variantId, quantity: next.quantity },
        headers,
      );
    }
  } catch (e) {
    return { error: problem(e) };
  }
  redirect("/cart");
}
/** Forgets this device's bag only once it has an order. A different, still-open bag is kept. */
export async function startNewBag(_: Result): Promise<Result> {
  const c = await capability("bag");
  let open = false;
  if (c) {
    try {
      open = !(
        await api<Cart>(`carts/${segment(c.id)}`, "GET", undefined, {
          "X-Cart-Token": c.token,
        })
      ).submitted;
    } catch (e) {
      if (!(e instanceof ShopError && e.status === 404))
        return {
          error:
            "We couldn’t check your bag just now, so it was kept. Try again.",
        };
    }
    if (!open) await forget("bag");
  }
  redirect(open ? "/cart" : "/shop");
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
    return {
      error: "Enter a whole number from 0 to 1,000. 0 removes the item.",
    };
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
      error:
        trade && bag
          ? "Sign in to your customer account again to place a trade order."
          : bagNotOpen,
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
    const attribution = storedCampaign(
      (await cookies()).get(campaignCookie)?.value,
    );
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
      error: !(e instanceof ShopError)
        ? unknownOutcome
        : e.status === 409
          ? await explainConflict(trade, bag.id, headers)
          : e.status >= 500
            ? unknownOutcome
            : problem(e),
    };
  }
  redirect("/track");
}
// A 409 placed nothing; re-read the bag to say whether an earlier attempt did.
async function explainConflict(
  trade: boolean,
  id: string,
  headers: Record<string, string>,
) {
  let current: Cart | null = null;
  try {
    current = await api<Cart>(
      `carts/${segment(id)}${trade ? "/trade" : ""}`,
      "GET",
      undefined,
      headers,
    );
  } catch {
    /* Reported as unchecked, never as unordered. */
  }
  return conflictOutcome(current);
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
    return {
      error:
        paymentProblem(e instanceof ShopError ? e.status : 503) ?? problem(e),
    };
  }
  return {
    message:
      "Test payment initiated. It’s now pending, so don’t initiate it again. Give the local pilot operator your order reference, not your private code, then use Refresh status after they run the simulation. No money moves.",
  };
}

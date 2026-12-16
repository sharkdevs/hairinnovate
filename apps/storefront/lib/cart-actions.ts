"use server";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { storedCampaign } from "./attribution";
import { cookieName } from "./preview-scope";
import {
  api,
  capability,
  forget,
  isGone,
  problem,
  saveCapability,
  segment,
  ShopError,
  text,
  type Cart,
  type Order,
  type ReviewedCart,
} from "./api";
import { readCheckout, type CheckoutState } from "./bag-review";
import {
  bagNotOpen,
  checkBag,
  checkMessages,
  checkMiss,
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
    let bag: Cart | null = null;
    if (c) {
      // A saved cart this catalogue doesn't have is replaced, not reported as an error.
      bag = await api<Cart>(`carts/${segment(c.id)}`, "GET", undefined, {
        "X-Cart-Token": c.token,
      }).catch((e: unknown) => {
        if (isGone(e)) return null;
        throw e;
      });
    }
    if (!c || !bag) {
      const newCart = await api<Cart & { cartToken: string }>(
        "carts",
        "POST",
        {},
      );
      await saveCapability("bag", newCart.id, newCart.cartToken);
      c = { id: newCart.id, token: newCart.cartToken };
      bag = newCart;
    }
    const path = `carts/${segment(c.id)}`,
      headers = { "X-Cart-Token": c.token };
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
/** Only dismiss the original submitted bag, not a replacement from another tab. */
export async function startNewBag(original: string): Promise<Result> {
  const c = await capability("bag");
  if (c && c.id !== original) redirect("/cart");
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
            "We couldn’t check your cart just now, so it was kept. Try again.",
        };
    }
    if (!open) await forget("bag");
  }
  redirect(open ? "/cart" : "/shop");
}
export async function updateBag(
  original: string,
  variantId: string,
  _: Result,
  form: FormData,
): Promise<Result> {
  const c = await capability("bag");
  if (!c || c.id !== original)
    return {
      error:
        "This cart is no longer open on this device. Your edit wasn’t applied. Refresh the page to review your current cart.",
    };
  const quantity = qty(form);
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
  state: CheckoutState,
  form: FormData,
): Promise<CheckoutState> {
  return checkout(false, form, state);
}
export async function tradeCheckout(
  state: CheckoutState,
  form: FormData,
): Promise<CheckoutState> {
  return checkout(true, form, state);
}

async function checkoutSession(trade: boolean, check?: { original: string }) {
  const bag = await capability("bag");
  if (!bag) return { error: check ? checkMessages.notOpen : bagNotOpen };
  if (check && bag.id !== check.original)
    return { error: checkMessages.changed };
  const buyer = trade ? await capability("buyer") : null;
  if (trade && !buyer)
    return {
      error: check
        ? "Sign in to the same customer account to check this trade order."
        : "Sign in to your customer account again to place a trade order.",
    };
  return {
    id: bag.id,
    headers: {
      "X-Cart-Token": bag.token,
      ...(buyer ? { Authorization: `Bearer ${buyer.token}` } : {}),
    },
  };
}

async function submittedBag(original: string, trade: boolean) {
  const bag = await checkoutSession(trade, { original });
  if (!bag.headers) return { error: bag.error };
  const current = await reread(trade, bag.id, bag.headers);
  if (typeof current === "number")
    return {
      error: current === 404 ? checkMessages.notOpen : checkMessages.unchecked,
    };
  const error = checkBag(original, current);
  if (error) return { error };
  return { ...bag, current };
}

export async function openCheck(
  original: string,
  trade: boolean,
): Promise<
  | { error: string }
  | (Pick<ReviewedCart, "review" | "currency" | "subtotal"> & {
      trade: boolean;
    })
> {
  const result = await submittedBag(original, trade);
  if (!("current" in result)) return { error: result.error };
  const { review, currency, subtotal } = result.current;
  return { review, currency, subtotal, trade };
}

export async function checkOrder(
  original: string,
  trade: boolean,
  state: CheckoutState,
  form: FormData,
): Promise<CheckoutState> {
  const next = await checkout(trade, form, state, { original });
  return { misses: state.misses, ...next };
}

async function checkout(
  trade: boolean,
  form: FormData,
  previous: CheckoutState,
  check?: { original: string },
): Promise<CheckoutState> {
  const { values, errors, reviewKey } = readCheckout(
    (k) => form.get(k),
    trade,
    !!check,
  );
  const bag = check
    ? await submittedBag(check.original, trade)
    : await checkoutSession(trade);
  if ("error" in bag) return { values, error: bag.error, closed: !!check };
  const { headers } = bag;
  if (Object.keys(errors).length)
    return {
      values,
      errors,
      error: check
        ? checkMessages.invalid
        : // Unverified: an earlier, timed-out attempt from this bag may have committed.
          "Check the highlighted details. This attempt wasn’t sent.",
    };
  const { name, phone, method, address } = values;
  try {
    const attribution = storedCampaign(
      (await cookies()).get(cookieName("campaign"))?.value,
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
    if (e instanceof ShopError && e.status === 409) {
      // A 409 placed nothing; re-read the bag to say whether an earlier attempt did.
      const current = await reread(trade, bag.id, headers);
      const cart = typeof current === "number" ? null : current;
      if (!check)
        return {
          values,
          error: conflictOutcome(cart),
          submitted: !!cart?.submitted,
          review: true,
        };
      if (!cart) return { values, error: checkMessages.unchecked };
      if (!cart.submitted)
        return { values, error: checkMessages.changed, closed: true };
      const misses = (previous.misses ?? 0) + 1;
      return { values, misses, ...checkMiss(misses) };
    }
    return {
      values,
      error:
        !(e instanceof ShopError) || e.status >= 500
          ? check
            ? checkMessages.unknown
            : unknownOutcome
          : problem(e),
    };
  }
  redirect("/track");
}
async function reread(
  trade: boolean,
  id: string,
  headers: Record<string, string>,
): Promise<ReviewedCart | number> {
  try {
    return await api<ReviewedCart>(
      `carts/${segment(id)}${trade ? "/trade" : ""}`,
      "GET",
      undefined,
      headers,
    );
  } catch (e) {
    return e instanceof ShopError ? e.status : 503;
  }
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
export async function closeOrder(original: string): Promise<Result> {
  const order = await capability("order");
  if (!order || order.id !== original)
    return {
      error:
        "This order is no longer open on this device. No order was closed by this action. Use Refresh status to see what’s open.",
    };
  await forget("order");
  redirect("/track");
}
export async function startPayment(
  original: string,
  key: string,
  _: Result,
): Promise<Result> {
  const order = await capability("order");
  if (!order || order.id !== original)
    return {
      error:
        "This order is no longer open on this device. No test payment was started by this action. Use Refresh status and check the order reference before paying.",
    };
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

"use server";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { describeOptions } from "@hair/shared";
import { storedCampaign } from "./attribution";
import { cookieName } from "./preview-scope";
import {
  api,
  buyerAccount,
  capability,
  forget,
  isGone,
  problem,
  saveCapability,
  segment,
  signInStamp,
  ShopError,
  text,
  trackedOrder,
  trackingSignIn,
  type Cart,
  type CheckoutBinding,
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
import {
  addedQuantity,
  cartUnits,
  parseBagQuantity,
  units,
} from "./bag-quantity";
import { paymentProblem } from "./payment-step";
import type { Result } from "@hair/ui/forms";

function qty(form: FormData) {
  return parseBagQuantity(text(form, "quantity", 4)) ?? -1;
}
/** `units` is the cart's piece count after a successful addition, for the bag badge. */
/** `variantId` is the option the result is about, so a page can drop it once the shopper picks another. */
export type AddResult = Result & {
  units?: number;
  variantId?: string;
  /** The refusal is about the cart itself, so the cart link goes with it. */
  openCart?: boolean;
};
/** Adds to the cart and stays on the page; the message names the exact option the cart now holds. */
export async function addToCart(
  _: AddResult,
  form: FormData,
): Promise<AddResult> {
  const variantId = text(form, "variantId", 100);
  return { ...(await addOption(variantId, form)), variantId };
}
async function addOption(
  variantId: string | undefined,
  form: FormData,
): Promise<AddResult> {
  const quantity = qty(form);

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
    // A bag with an order never changes; the bag page explains it and offers a new bag.
    if (bag.submitted)
      return {
        error:
          "Your cart was already sent to checkout, so nothing was added. Open your cart to start a new one.",
        openCart: true,
      };
    const current =
      bag.items.find((i) => i.variantId === variantId)?.quantity ?? 0;
    // Explains the limit up front; the API still enforces it atomically if another tab adds meanwhile.
    const next = addedQuantity(current, quantity);
    if ("error" in next) return next;
    const saved = await api<Cart>(
      `carts/${segment(c.id)}/items/add`,
      "POST",
      { variantId, quantity },
      { "X-Cart-Token": c.token },
    );
    const line = saved.items.find((i) => i.variantId === variantId);
    const named = line?.selection
      ? [line.selection.name, describeOptions(line.selection.attributes)]
          .filter(Boolean)
          .join(", ")
      : "the item";
    const pieces = cartUnits(saved);
    return {
      message: `Added ${units(quantity)} × ${named}${line ? ` (SKU ${line.sku})` : ""} to your cart. Your cart has ${units(pieces)} ${pieces === 1 ? "piece" : "pieces"}.`,
      units: pieces,
    };
  } catch (e) {
    return { error: problem(e) };
  }
}
/** Only dismiss the original submitted bag, not a replacement from another tab. */
export async function startNewBag({
  original,
  signIn,
}: CheckoutBinding): Promise<Result> {
  if (signInStamp(await capability("buyer")) !== signIn)
    return {
      error:
        "Your sign-in has changed. Refresh your cart. Nothing was cleared.",
    };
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
  { original, signIn }: CheckoutBinding,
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
    const buyer = await capability("buyer");
    if (
      signInStamp(buyer) !== signIn ||
      (buyer && !(await buyerAccount(buyer)))
    )
      return {
        error:
          "Your sign-in has changed or expired. Nothing was edited. Review your account and refresh the cart.",
      };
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
/**
 * Switches a cart line to another option of the same product (such as another length), keeping its units.
 * Bound to the line and quantity the shopper saw: an edit from another window is reported, never overwritten.
 */
export async function changeBagOption(
  { original, signIn }: CheckoutBinding,
  variantId: string,
  quantity: number,
  _: Result,
  form: FormData,
): Promise<Result> {
  const c = await capability("bag");
  if (!c || c.id !== original)
    return {
      error:
        "This cart is no longer open on this device. Your change wasn’t applied. Refresh the page to review your current cart.",
    };
  const toVariantId = text(form, "toVariantId", 100);
  if (!toVariantId) return { error: "Choose an option." };
  if (toVariantId === variantId)
    return { message: "That option is already in your cart." };
  try {
    const buyer = await capability("buyer");
    if (
      signInStamp(buyer) !== signIn ||
      (buyer && !(await buyerAccount(buyer)))
    )
      return {
        error:
          "Your sign-in has changed or expired. Nothing was edited. Review your account and refresh the cart.",
      };
    await api(
      `carts/${segment(c.id)}/items/change`,
      "POST",
      { variantId, quantity, toVariantId },
      { "X-Cart-Token": c.token },
    );
  } catch (e) {
    if (e instanceof ShopError && e.status === 409) {
      // Unchanged line: the new option was refused (sold out, short or withdrawn). Show current availability in place.
      const kept = await api<Cart>(`carts/${segment(c.id)}`, "GET", undefined, {
        "X-Cart-Token": c.token,
      }).then(
        (cart) =>
          cart.items.find((i) => i.variantId === variantId)?.quantity ===
          quantity,
        () => false,
      );
      if (kept) {
        refresh();
        return {
          error:
            "That option isn’t available in this quantity right now. Your cart still has the option you chose before.",
        };
      }
      return {
        error:
          "This item changed in another window. Nothing was changed here. Refresh the page to review your cart.",
      };
    }
    return { error: problem(e) };
  }
  // Re-reads the cart in place: the shopper keeps their scroll position and the line shows its new option.
  refresh();
  return {};
}
export async function startCheckout(
  binding: CheckoutBinding,
  trade: boolean,
  state: CheckoutState,
  form: FormData,
): Promise<CheckoutState> {
  return checkout(binding, trade, form, state, false);
}

async function checkoutSession(
  binding: CheckoutBinding,
  trade: boolean,
  check: boolean,
) {
  const bag = await capability("bag");
  if (!bag) return { error: check ? checkMessages.notOpen : bagNotOpen };
  if (bag.id !== binding.original)
    return {
      error: check
        ? checkMessages.changed
        : "Your cart has changed. Nothing was sent. Return to your cart to review it.",
    };
  const buyer = await capability("buyer");
  if (signInStamp(buyer) !== binding.signIn)
    return {
      error:
        "Your sign-in has changed. Nothing was sent. Review your account and cart before continuing.",
    };
  if ((trade || binding.accountKey) && !buyer)
    return {
      error: check
        ? "Sign in to the same customer account to check this order."
        : "Sign in to your customer account again to continue.",
    };
  return {
    id: bag.id,
    headers: {
      "X-Cart-Token": bag.token,
      ...(buyer ? { Authorization: `Bearer ${buyer.token}` } : {}),
    },
  };
}

async function submittedBag(binding: CheckoutBinding, trade: boolean) {
  const bag = await checkoutSession(binding, trade, true);
  if (!bag.headers) return { error: bag.error };
  const current = await reread(trade, bag.id, bag.headers);
  if (typeof current === "number")
    return {
      error: current === 404 ? checkMessages.notOpen : checkMessages.unchecked,
    };
  const error = checkBag(binding.original, current);
  if (error) return { error };
  return { ...bag, current };
}

export async function openCheck(
  binding: CheckoutBinding,
  trade: boolean,
): Promise<
  | { error: string }
  | (Pick<ReviewedCart, "review" | "currency" | "subtotal"> & {
      trade: boolean;
    })
> {
  const result = await submittedBag(binding, trade);
  if (!("current" in result)) return { error: result.error };
  const { review, currency, subtotal } = result.current;
  return { review, currency, subtotal, trade };
}

export async function checkOrder(
  binding: CheckoutBinding,
  trade: boolean,
  state: CheckoutState,
  form: FormData,
): Promise<CheckoutState> {
  const next = await checkout(binding, trade, form, state, true);
  return { misses: state.misses, ...next };
}

async function checkout(
  binding: CheckoutBinding,
  trade: boolean,
  form: FormData,
  previous: CheckoutState,
  check: boolean,
): Promise<CheckoutState> {
  const { values, errors, reviewKey } = readCheckout(
    (k) => form.get(k),
    trade || !!binding.accountKey,
    check,
  );
  const bag = check
    ? await submittedBag(binding, trade)
    : await checkoutSession(binding, trade, false);
  if ("error" in bag) return { values, error: bag.error, closed: true };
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
      trade
        ? "checkout/trade"
        : binding.accountKey
          ? "checkout/account"
          : "checkout",
      "POST",
      {
        cartId: bag.id,
        reviewKey,
        ...(trade
          ? {}
          : binding.accountKey
            ? { accountKey: binding.accountKey }
            : { customer: { name, phone } }),
        fulfilment: { method, ...(method === "DELIVERY" ? { address } : {}) },
        paymentMethod: "TEST",
        attribution,
      },
      { ...headers, "Idempotency-Key": bag.id },
    );
    await saveCapability(
      "order",
      order.orderNumber,
      order.lookupToken,
      binding.signIn,
    );
    await forget("bag");
  } catch (e) {
    if (e instanceof ShopError && e.status === 401)
      return {
        closed: true,
        error:
          "Your sign-in expired. Sign in to the same account and review your cart or order history before continuing.",
      };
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
    await saveCapability("order", id, token, await trackingSignIn());
  } catch (e) {
    return { error: problem(e) };
  }
  redirect("/track");
}
type TrackingBinding = { reference: string; signIn: string | null };
async function displayedOrder({ reference, signIn }: TrackingBinding) {
  const order = await trackedOrder();
  return order?.id === reference && order.signIn === signIn ? order : null;
}
export async function closeOrder(original: TrackingBinding): Promise<Result> {
  let order;
  try {
    order = await displayedOrder(original);
  } catch (e) {
    return { error: problem(e) };
  }
  if (!order)
    return {
      error:
        "This order is no longer open in the same session. No order was closed by this action. Use Refresh status to see what’s open.",
    };
  await forget("order");
  redirect("/track");
}
export async function startPayment(
  original: TrackingBinding,
  key: string,
): Promise<Result> {
  try {
    const order = await displayedOrder(original);
    if (!order)
      return {
        error:
          "This order is no longer open in the same session. No test payment was started by this action. Use Refresh status and check the order reference before paying.",
      };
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

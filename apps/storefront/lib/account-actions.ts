"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { MarketingChannel } from "@hair/contracts/account";
import type { Result } from "@hair/ui/forms";
import {
  api,
  capability,
  forget,
  saveCapability,
  signInStamp,
  ShopError,
  text,
} from "./api";
export async function customerLogin(_: Result, f: FormData): Promise<Result> {
  const phone = text(f, "phone", 48),
    password = f.get("password");
  if (
    !phone ||
    typeof password !== "string" ||
    !password ||
    password.length > 256
  )
    return { error: "Enter your phone number and password." };
  try {
    const r = await api<{ token: string; customer: { id: string } }>(
      "store/auth/login",
      "POST",
      { phone, password },
    );
    await forget("order");
    await saveCapability("buyer", r.customer.id, r.token);
  } catch (e) {
    return {
      error:
        e instanceof ShopError && e.status < 500
          ? "Sign-in was not accepted. Check your details or try again later."
          : "Sign-in is unavailable. Try again.",
    };
  }
  redirect("/account");
}
export async function customerLogout(signIn: string | null): Promise<Result> {
  const c = await capability("buyer");
  if (signInStamp(c) !== signIn)
    return {
      error:
        "Your sign-in has changed. Refresh the page to see the current account before signing out.",
    };
  if (c)
    try {
      await api("store/auth/logout", "POST", undefined, {
        Authorization: `Bearer ${c.token}`,
      });
    } catch (e) {
      if (!(e instanceof ShopError && e.status === 401)) throw e;
    }
  await forget("order");
  await forget("buyer");
  redirect("/account");
}

export async function saveSettings(
  signIn: string,
  version: string,
  key: string,
  channel: MarketingChannel | undefined,
  form: FormData,
): Promise<Result> {
  const buyer = await capability("buyer");
  if (!buyer || signInStamp(buyer) !== signIn)
    return {
      error:
        "Your sign-in has changed. Return to your account. Nothing was sent.",
    };
  const name = text(form, "name", 120);
  const choice = form.get("choice");
  if (channel ? choice !== "allow" && choice !== "decline" : !name)
    return {
      error: channel
        ? "Choose allow or decline before saving."
        : "Enter a name of up to 120 characters.",
    };
  try {
    await api(
      "store/account/settings",
      "PATCH",
      {
        version,
        ...(channel ? { channel, granted: choice === "allow" } : { name }),
      },
      {
        Authorization: `Bearer ${buyer.token}`,
        "Idempotency-Key": key,
      },
    );
  } catch (e) {
    if (e instanceof ShopError && e.status === 401)
      return {
        error: "Your sign-in expired. Sign in again to review your details.",
      };
    if (e instanceof ShopError && e.status === 409)
      return {
        error:
          "Your settings have changed. Refresh this page and review your latest choices before saving.",
      };
    if (e instanceof ShopError && e.status === 400)
      return {
        error: channel
          ? "Choose allow or decline for this channel."
          : "Enter a name of up to 120 characters on one line.",
      };
    return {
      error:
        "We couldn’t confirm the change. Refresh this page to check the latest details.",
    };
  }
  revalidatePath("/account");
  revalidatePath("/account/details");
  return {
    message: channel
      ? "Choice recorded. Check the current preference below."
      : "Name saved.",
  };
}

export async function orderAgain(
  signIn: string,
  cartId: string | null,
  orderNumber: string,
  key: string,
): Promise<Result> {
  const [buyer, bag] = await Promise.all([
    capability("buyer"),
    capability("bag"),
  ]);
  if (!buyer || signInStamp(buyer) !== signIn)
    return {
      error:
        "Your sign-in has changed. Refresh your account. Nothing was sent.",
    };
  if ((bag?.id ?? null) !== cartId)
    return {
      error:
        "Your cart has changed. Nothing was added. Open your cart to review it first.",
    };
  try {
    const result = await api<{ id: string; cartToken?: string }>(
      "store/orders/reorder",
      "POST",
      { orderNumber, cartId: bag?.id },
      {
        Authorization: `Bearer ${buyer.token}`,
        "Idempotency-Key": key,
        ...(bag ? { "X-Cart-Token": bag.token } : {}),
      },
    );
    if (!bag) {
      if (!result.cartToken) throw new ShopError(503);
      await saveCapability("bag", result.id, result.cartToken);
    }
  } catch (e) {
    if (e instanceof ShopError && e.status === 401)
      return {
        error: "Your sign-in expired. Sign in again to open your orders.",
      };
    if (e instanceof ShopError && e.status === 409)
      return {
        error:
          "The cart is closed or can’t fit this selection, or an option or stock level changed. Nothing was added. Review your cart or choose another option in the shop.",
      };
    if (e instanceof ShopError && e.status === 404)
      return {
        error:
          "That order or cart isn’t available. Review your current cart and account.",
      };
    return {
      error:
        "We couldn’t confirm the cart update. Check your cart, or retry this selection. No order was placed.",
    };
  }
  redirect("/cart");
}

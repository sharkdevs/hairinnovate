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
  text,
  type Cart,
  type Order,
} from "./api";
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
  if (!c || quantity < 0)
    return { error: "Enter a whole quantity, or 0 to remove the item." };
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
  redirect("/cart");
}
export async function startCheckout(
  _: Result,
  form: FormData,
): Promise<Result> {
  return checkout(false, form);
}
export async function tradeCheckout(
  _: Result,
  form: FormData,
): Promise<Result> {
  return checkout(true, form);
}
async function checkout(trade: boolean, form: FormData): Promise<Result> {
  if (!form.has("confirm"))
    return { error: "Review the items and confirm this test order." };
  const bag = await capability("bag"),
    buyer = trade ? await capability("buyer") : null,
    name = text(form, "name", 120),
    phone = text(form, "phone", 32),
    method = text(form, "method", 16),
    address = text(form, "address", 360);
  if (
    !bag ||
    (trade ? !buyer : !name || !phone) ||
    !["PICKUP", "DELIVERY"].includes(method) ||
    (method === "DELIVERY" && !address)
  )
    return {
      error:
        "Check your account or contact details and fulfilment choice. Delivery needs an address.",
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
        reviewKey: text(form, "reviewKey", 64),
        ...(trade ? {} : { customer: { name, phone } }),
        fulfilment: { method, ...(method === "DELIVERY" ? { address } : {}) },
        paymentMethod: "TEST",
        attribution,
      },
      {
        "X-Cart-Token": bag.token,
        "Idempotency-Key": bag.id,
        ...(buyer ? { Authorization: `Bearer ${buyer.token}` } : {}),
      },
    );
    await saveCapability("order", order.orderNumber, order.lookupToken);
    await forget("bag");
  } catch (e) {
    return { error: problem(e) };
  }
  redirect("/track");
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

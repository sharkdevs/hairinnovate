import "server-only";
import { cookies } from "next/headers";
import { createHmac } from "node:crypto";
import type { BuyerAccount } from "@hair/contracts/account";
import { cookieName } from "./data-mode";
import type {
  CartLineChoice,
  CartStockLine,
  CheckoutReview,
  CommerceLine,
  RetailProduct,
  Page,
  TradeLineIssue,
} from "@hair/contracts";

const base = (
  process.env.API_BASE_URL ?? "http://127.0.0.1:4100/api/v1"
).replace(/\/$/, "");
export class ShopError extends Error {
  constructor(public status: number) {
    super(`Store API ${status}`);
  }
}
export async function api<T>(
  path: string,
  method = "GET",
  data?: unknown,
  headers: Record<string, string> = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${base}/${path}`, {
      method,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(12000),
      headers: {
        ...(data !== undefined ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
    });
  } catch {
    throw new ShopError(503);
  }
  if (!response.ok) throw new ShopError(response.status);
  return response.status === 204
    ? (undefined as T)
    : (response.json() as Promise<T>);
}
export function problem(error: unknown) {
  const status = error instanceof ShopError ? error.status : 503;
  if (status === 404 || status === 401 || status === 403)
    return "We couldn’t open that record. Check your reference and private access code.";
  if (status === 409)
    return "The item, price or status has changed. Refresh the page and review the current details.";
  if (status === 400 || status === 422)
    return "The details weren’t accepted. Check the fields, quantity and availability before trying again.";
  if (status === 429)
    return "Too many attempts. Please wait before trying again.";
  return "We couldn’t reach the service. Please try again.";
}
export function text(form: FormData, key: string, max = 250) {
  const value = form.get(key);
  if (typeof value !== "string" || value.trim().length > max) return "";
  return value.trim();
}
type CapabilityName = "buyer" | "bag" | "job";
async function readCapability(name: CapabilityName | "order") {
  const raw = (await cookies()).get(cookieName(name))?.value;
  if (!raw) return null;
  let record: unknown;
  try {
    record = JSON.parse(raw);
  } catch {
    /* Treat an invalid cookie as absent. */
    return null;
  }
  if (!Array.isArray(record)) return null;
  const [id, token] = record;
  if (
    typeof id !== "string" ||
    typeof token !== "string" ||
    id.length > 120 ||
    token.length > 512
  )
    return null;
  const signIn: unknown = record[2];
  return { id, token, signIn };
}
export async function capability(name: CapabilityName) {
  const c = await readCapability(name);
  return c && { id: c.id, token: c.token };
}
type Buyer = Awaited<ReturnType<typeof capability>>;

/** Binds a form to one sign-in without capturing a bearer token in the action. */
export function signInStamp(buyer: Buyer) {
  return (
    buyer &&
    createHmac("sha256", buyer.token)
      .update(`shopper:${buyer.id}`)
      .digest("hex")
  );
}
export async function buyerAccount(buyer: Buyer) {
  if (!buyer) return null;
  try {
    return await api<BuyerAccount>("store/account", "GET", undefined, {
      Authorization: `Bearer ${buyer.token}`,
    });
  } catch (e) {
    if (e instanceof ShopError && e.status === 401) return null;
    throw e;
  }
}
export async function trackingSignIn() {
  const buyer = await capability("buyer");
  return (await buyerAccount(buyer)) ? signInStamp(buyer) : null;
}
export async function trackedOrder() {
  const order = await readCapability("order");
  if (!order) return null;
  const signIn = await trackingSignIn();
  // Guest access is explicitly null. An older unscoped order must be reopened by code.
  if (order.signIn !== signIn) return null;
  return { id: order.id, token: order.token, signIn };
}
export type CheckoutBinding = {
  original: string;
  signIn: string | null;
  accountKey?: string;
};
export async function saveCapability(
  ...args:
    | [name: CapabilityName, id: string, token: string]
    | [name: "order", id: string, token: string, signIn: string | null]
) {
  const [name, ...record] = args;
  (await cookies()).set(cookieName(name), JSON.stringify(record), {
    path: "/",
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
  });
}
export async function forget(name: string) {
  (await cookies()).delete(cookieName(name));
}
/** A saved record that this API no longer has, or no longer accepts the saved token for. */
export function isGone(error: unknown) {
  return (
    error instanceof ShopError &&
    (error.status === 404 || error.status === 401 || error.status === 403)
  );
}
export const segment = encodeURIComponent;

export type Category = RetailProduct["category"];
export type Product = RetailProduct;
export type Products = Page<Product> & { pageSize?: number };
export type Cart = {
  id: string;
  items: CommerceLine[];
  unavailableItems?: { variantId: string; quantity: number }[];
  subtotal: string;
  currency: string;
  /** True once an order exists for this bag. It can no longer change or place another order. */
  submitted?: boolean;
  stock?: CartStockLine[];
  tradeIssues?: TradeLineIssue[];
  /** Plain cart view only: the options each line can switch to. */
  choices?: CartLineChoice[];
};
export type ReviewedCart = Cart & { review: CheckoutReview };
export type Order = {
  orderNumber: string;
  status: string;
  paymentStatus: string;
  fulfilmentMethod: string;
  subtotal: string;
  deliveryFee: string;
  total: string;
  currency: string;
  paid: string;
  refunded: string;
  balance: string;
  expiresAt: string | null;
  items: CommerceLine[];
  history: { status: string; createdAt: string }[];
};

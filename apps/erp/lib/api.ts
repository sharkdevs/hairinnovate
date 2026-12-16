import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { catalogueSnapshotDate } from "@hair/shared";
import type {
  StaffPrincipal,
  RetailProduct,
  RetailVariant,
} from "@hair/contracts";

const base = (
  process.env.API_BASE_URL ?? "http://127.0.0.1:4100/api/v1"
).replace(/\/$/, "");
// A dated catalogue preview (CATALOGUE_SNAPSHOT_DATE, as on its shop) keeps its own sign-in,
// so switching a browser between preview databases leaves the other sign-in intact.
// The same shared check as the shop; next.config.mjs refuses to start with an invalid date.
const snapshot = catalogueSnapshotDate(process.env);
export const STAFF_COOKIE = snapshot
  ? `hi_${snapshot.replaceAll("-", "")}_staff`
  : "hi_staff";
export class StaffError extends Error {
  constructor(
    public status: number,
    // The API's short reason, for callers that must tell outcomes apart; staff see mapped text.
    public reason?: string,
  ) {
    super(`Staff API ${status}`);
  }
}
async function reasonOf(r: Response) {
  try {
    const { message } = (await r.json()) as { message?: unknown };
    return typeof message === "string" ? message.slice(0, 200) : undefined;
  } catch {
    return undefined;
  }
}
export async function call<T>(
  path: string,
  method = "GET",
  data?: unknown,
  auth = true,
  key?: string,
): Promise<T> {
  const token = auth ? (await cookies()).get(STAFF_COOKIE)?.value : undefined;
  if (auth && !token) throw new StaffError(401);
  let r: Response;
  try {
    r = await fetch(`${base}/${path}`, {
      method,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(12000),
      headers: {
        ...(data !== undefined ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(key ? { "Idempotency-Key": key } : {}),
      },
      ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
    });
  } catch {
    throw new StaffError(503);
  }
  if (!r.ok) throw new StaffError(r.status, await reasonOf(r));
  const body = await r.text();
  return body ? (JSON.parse(body) as T) : (undefined as T);
}
export type Staff = StaffPrincipal;
export const me = cache(async () => {
  try {
    return await call<Staff>("me");
  } catch (e) {
    if (e instanceof StaffError && (e.status === 401 || e.status === 403))
      redirect("/login");
    throw e;
  }
});
export function has(user: Staff, perm: string) {
  return user.permissions.includes(perm);
}
export async function requirePerm(permission: string) {
  const user = await me();
  if (!has(user, permission)) redirect("/restricted");
  return user;
}
export function issue(e: unknown) {
  const status = e instanceof StaffError ? e.status : 503;
  if (status === 401) return "Your session has ended. Sign in again.";
  if (status === 403) return "You don’t have permission for this action.";
  if (status === 400 || status === 422)
    return "The API rejected these details. Check the fields, amounts and required identifiers.";
  if (status === 404) return "That record is not available in your workspace.";
  if (status === 409)
    return "The record changed or conflicts with an existing entry. Refresh and check its current state.";
  if (status === 429)
    return "Too many attempts. Please wait before trying again.";
  return "The service didn’t confirm the request. Check the record before retrying.";
}
export function text(f: FormData, k: string, max = 250) {
  const v = f.get(k);
  return typeof v === "string" && v.trim().length <= max ? v.trim() : "";
}
export const seg = encodeURIComponent;
export type Category = RetailProduct["category"] & { archived?: boolean };
export type Variant = RetailVariant & {
  active?: boolean;
  barcode?: string | null;
};
export type Product = Omit<RetailProduct, "variants"> & {
  published: boolean;
  archived: boolean;
  variants: Variant[];
};
export type Stock = {
  variantId: string;
  sku: string;
  locationId: string;
  onHand: number;
  reserved: number;
  unavailable: number;
  available: number;
};
export type Location = { id: string; branchId: string; name: string };
export type List<T> = {
  items: T[];
  page?: number;
  total?: number;
  pageSize?: number;
};

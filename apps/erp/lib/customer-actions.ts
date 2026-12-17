"use server";
import { redirect } from "next/navigation";
import type { Result } from "@hair/ui/forms";
import { call, issue, requirePerm, seg, text } from "./api";
import type { Paged } from "./queue";
import { consentSignInChanged, sameSignIn } from "./sign-in-guard";

export type CustomerMatches =
  | {
      items: { id: string; name: string; phone: string }[];
      total: number;
      hasMore: boolean;
    }
  | { error: string };
// Branch-scoped search for pickers that must not navigate away (for example a basket in progress).
export async function searchCustomers(term: string): Promise<CustomerMatches> {
  await requirePerm("customers.manage");
  const query = new URLSearchParams({
    limit: "20",
    q: String(term).trim().slice(0, 80),
  });
  try {
    const r = await call<Paged<{ id: string; name: string; phone: string }>>(
      `admin/customers?${query}`,
    );
    return {
      items: r.items.map(({ id, name, phone }) => ({ id, name, phone })),
      total: r.total,
      hasMore: r.hasMore,
    };
  } catch (e) {
    return { error: issue(e) };
  }
}
export async function saveCustomer(_: Result, f: FormData): Promise<Result> {
  await requirePerm("customers.manage");
  let id;
  try {
    const c = await call<{ id: string }>("admin/customers", "POST", {
      name: text(f, "name", 120),
      phone: text(f, "phone", 35),
      email: text(f, "email", 254) || undefined,
    });
    id = c.id;
  } catch (e) {
    return { error: issue(e) };
  }
  redirect(`/customers/${seg(id)}`);
}
export async function updateCustomer(
  id: string,
  kind: "address" | "consent",
  _: Result,
  f: FormData,
): Promise<Result> {
  const u = await requirePerm("customers.manage");
  if (kind === "consent" && !sameSignIn(f, u))
    return { error: consentSignInChanged };
  const g = (k: string) => text(f, k, 500);
  const data =
    kind === "address"
      ? { label: g("label"), address: g("address") }
      : {
          channel: g("channel"),
          purpose: g("purpose"),
          granted: g("decision") === "GRANTED",
          evidence: g("evidence"),
        };
  try {
    await call(
      `admin/customers/${seg(id)}/${kind === "address" ? "addresses" : "consents"}`,
      "POST",
      data,
    );
  } catch (e) {
    return { error: issue(e) };
  }
  redirect(`/customers/${seg(id)}`);
}
export async function linkCustomer(_: Result, f: FormData): Promise<Result> {
  await requirePerm("customers.manage");
  if (!f.has("confirm"))
    return {
      error: "Verify the customer in person before linking the profile.",
    };
  let id;
  try {
    const c = await call<{ id: string }>("admin/customers/link", "POST", {
      name: text(f, "name", 120),
      phone: text(f, "phone", 35),
      verificationMethod: "IN_PERSON",
      evidence: text(f, "evidence", 300),
    });
    id = c.id;
  } catch (e) {
    return { error: issue(e) };
  }
  redirect(`/customers/${seg(id)}`);
}

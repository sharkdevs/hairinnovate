"use server";
import { redirect } from "next/navigation";
import type { Result } from "@hair/ui/forms";
import { call, has, issue, requirePerm, seg, text } from "./api";
import { readTradeLines } from "./trade-lines";
export async function tradeChange(
  op: "base" | "list" | "account" | "approval",
  id: string,
  _: Result,
  f: FormData,
): Promise<Result> {
  const u = await requirePerm("trade.manage"),
    g = (k: string) => text(f, k, 160);
  let path,
    body,
    method = "POST";
  switch (op) {
    case "base": {
      if (!has(u, "prices.edit"))
        return { error: "Price-edit permission is required." };
      const items = readTradeLines(f);
      if (!items)
        return {
          error:
            "Check every SKU line: choose a variant, a positive price and a minimum of at least 1.",
        };
      path = "base-price-lists";
      body = { name: g("name"), currency: "KES", items };
      break;
    }
    case "list":
      path = "price-lists";
      body = { priceListId: g("listId"), minimumUnits: Number(g("minimum")) };
      break;
    case "account":
      path = "accounts";
      body = {
        customerId: g("customerId"),
        priceListId: g("listId"),
        businessName: g("name"),
      };
      break;
    case "approval":
      if (!f.has("confirm")) return { error: "Confirm the account change." };
      path = `accounts/${seg(id)}/status`;
      method = "PATCH";
      body = { status: g("status") };
      break;
    default:
      return { error: "Unknown trade operation." };
  }
  let saved: { id?: unknown } | null;
  try {
    saved = await call(`admin/trade/${path}`, method, body);
  } catch (e) {
    return { error: issue(e) };
  }
  // Registers and choosers show one page by name, and names can repeat, so
  // return to the exact record the API saved. Only its id enters the URL.
  const key = { base: "bid", list: "lid", account: "aid", approval: "aid" }[op];
  redirect(
    typeof saved?.id === "string"
      ? `/trade?${new URLSearchParams({ [key]: saved.id })}`
      : "/trade",
  );
}
export async function threadChange(
  op: "new" | "assign" | "note" | "order",
  id: string,
  _: Result,
  f: FormData,
): Promise<Result> {
  await requirePerm("communications.manage");
  const g = (k: string, max = 160) => text(f, k, max);
  const base = "admin/conversations";
  let path, data;
  switch (op) {
    case "new":
      path = base;
      data = { name: g("name"), phone: g("phone", 35), channel: g("channel") };
      break;
    case "assign":
      path = `${base}/${seg(id)}/assignments`;
      data = { userId: g("userId") };
      break;
    case "note":
      path = `${base}/${seg(id)}/messages`;
      data = { text: g("note", 1000) };
      break;
    case "order":
      path = `${base}/${seg(id)}/orders`;
      data = {
        orderId: g("orderId"),
        campaign: g("campaign", 80) || undefined,
      };
      break;
    default:
      return { error: "Unknown inbox operation." };
  }
  let target = id;
  try {
    const r = await call<{ id: string }>(path, "POST", data);
    if (op === "new") target = r.id;
  } catch (e) {
    return { error: issue(e) };
  }
  redirect(`/inbox/${seg(target)}`);
}

"use server";
import { redirect } from "next/navigation";
import type {
  CounterBasket,
  CounterQuote,
  RetailProduct,
} from "@hair/contracts";
import type { Result } from "@hair/ui/forms";
import {
  call,
  has,
  issue,
  requirePerm,
  seg,
  StaffError,
  text,
  type List,
} from "./api";
import { saleChoices, type SaleSearch } from "./sale-choices";
import { saleFailure, saleWait } from "./sale-outcome";

// Finds register options without navigating, so a basket in progress is kept. An empty term returns the
// first page, as when the register opens.
export async function searchSaleItems(term: unknown): Promise<SaleSearch> {
  const user = await requirePerm("sales.create");
  if (!has(user, "catalogue.read") || !has(user, "inventory.read"))
    redirect("/restricted");
  const q = typeof term === "string" ? term.trim().slice(0, 120) : "";
  const query = new URLSearchParams({ pageSize: "100", ...(q && { q }) });
  try {
    const r = await call<List<RetailProduct>>(
      `store/products?${query}`,
      "GET",
      undefined,
      false,
    );
    return {
      term: q,
      items: saleChoices(r.items),
      hasMore: (r.total ?? 0) > r.items.length,
    };
  } catch (e) {
    return { term: q, error: issue(e) };
  }
}

export async function previewSale(
  input: CounterBasket,
): Promise<CounterQuote | { error: string }> {
  await requirePerm("sales.create");
  try {
    return await call<CounterQuote>("pos/quotes", "POST", input);
  } catch (e) {
    if (
      input?.channel === "TRADE" &&
      e instanceof StaffError &&
      [403, 409].includes(e.status)
    )
      return {
        error:
          "No applicable trade quote. Check the approved account, price list and minimum quantity.",
      };
    if (input?.discount && e instanceof StaffError && e.status === 400)
      return {
        error:
          "Check the discount amount. It must be less than the basket subtotal.",
      };
    return { error: issue(e) };
  }
}

export async function makeSale(
  key: string,
  _: Result,
  f: FormData,
): Promise<Result> {
  const u = await requirePerm("sales.create"),
    ids = f.getAll("variantId"),
    qty = f.getAll("quantity");
  if (
    !f.has("confirm") ||
    !ids.length ||
    ids.length > 50 ||
    ids.length !== qty.length ||
    new Set(ids).size !== ids.length
  )
    return { error: "Choose distinct items and confirm this test sale." };
  const items = ids.map((variantId, i) => ({
      variantId,
      quantity: Number(qty[i]),
    })),
    amount = text(f, "paid", 16),
    customerId = text(f, "customer", 100),
    locationId = text(f, "location", 100),
    discount = text(f, "discount", 16),
    channel = text(f, "channel", 12),
    expectedPricing = text(f, "expectedPricing", 64);
  if (!locationId || !/^[0-9a-f]{64}$/.test(expectedPricing))
    return {
      error: "Review a current basket quote before recording the sale.",
    };
  if (channel === "TRADE" && !has(u, "trade.manage"))
    return { error: "Trade permission is required." };
  if (customerId && !has(u, "customers.manage"))
    return { error: "Customer permission is required." };
  if (discount && !has(u, "discount.apply"))
    return { error: "Discount permission is required." };
  let id;
  try {
    const r = await call<{ id: string }>(
      "pos/sales",
      "POST",
      {
        items,
        locationId,
        expectedPricing,
        customerId: customerId || undefined,
        channel: channel || "POS",
        tender: { method: "CASH", amount },
        ...(discount
          ? { discount: { amount: discount, reason: text(f, "reason", 240) } }
          : {}),
      },
      true,
      key,
      saleWait,
    );
    id = r.id;
  } catch (e) {
    // Without a confirmed order this sale may still have been committed; say which case this is.
    const failure = e instanceof StaffError ? e : new StaffError(503);
    return {
      error: saleFailure(failure.status, failure.reason) ?? issue(failure),
    };
  }
  redirect(`/orders/${seg(id)}`);
}
type Op = "status" | "tender" | "refund" | "decision";
export async function changeOrder(
  id: string,
  target: string,
  op: Op,
  key: string,
  _: Result,
  f: FormData,
): Promise<Result> {
  await requirePerm(
    op === "tender"
      ? "sales.create"
      : op === "decision"
        ? "payments.refund"
        : "orders.manage",
  );
  if (!f.has("confirm"))
    return { error: "Confirm the change before submitting." };
  const get = (k: string) => text(f, k, 240),
    reason = get("reason");
  let path,
    method = "POST",
    data;
  switch (op) {
    case "status":
      path = `admin/orders/${seg(id)}/status`;
      method = "PATCH";
      data = { status: get("status"), reason: reason || undefined };
      break;
    case "tender":
      path = `pos/sales/${seg(id)}/tenders`;
      data = { method: "CASH", amount: get("amount") };
      break;
    case "refund":
      path = `admin/payments/${seg(target)}/refunds`;
      data = {
        amount: get("amount"),
        reason,
        returns: get("orderItemId")
          ? [
              {
                orderItemId: get("orderItemId"),
                quantity: Number(get("quantity")),
                condition: get("condition"),
                disposition: get("disposition"),
              },
            ]
          : [],
      };
      break;
    case "decision":
      path = `admin/refunds/${seg(target)}`;
      method = "PATCH";
      data = { decision: get("decision"), reason };
      break;
    default:
      return { error: "Unknown order action." };
  }
  try {
    await call(path, method, data, true, key);
  } catch (e) {
    if (op === "tender") return { error: tenderFailure(e) };
    return { error: issue(e) };
  }
  redirect(`/orders/${seg(id)}`);
}

// This form's key is fixed until the order page reloads, and the API records a tender together with
// that key (commerce `once`): an exact resubmission returns the recorded payment instead of adding
// cash, and changed details are refused only after a payment from this form was recorded. Reloading
// issues a new key, so an amount that still fits the balance would be recorded again.
const reusedTenderKey = "Conflicting idempotency key";
const tenderAlreadyRecorded =
  "A payment was already recorded from this form, so this changed amount was not saved. This is not a failed payment: do not take or record more cash for it. Check this order's Payments, and View receipt → Since issue, for the recorded amount and the balance still due. To record a further payment, reload the order and use its new form.";
const tenderUnconfirmed =
  "The register could not confirm this payment. Do not take more cash or record it on another form. Keep this form open and, in a separate tab, check this order's Payments and View receipt → Since issue. Only if the payment is not there, enter the same amount here, confirm and choose Record payment again: a payment already recorded from this form then opens instead of being added twice.";
const tenderNotRecorded =
  "This payment was not recorded: the order cannot take it now, for example because it is already settled, a refund is under review or it changed at the same time. Reload the order and check its balance and Payments before recording cash.";

function tenderFailure(e: unknown) {
  const failure = e instanceof StaffError ? e : new StaffError(503);
  if (failure.status === 409) {
    if (failure.reason === reusedTenderKey) return tenderAlreadyRecorded;
    // A stated order, refund-review or concurrency conflict rolled this attempt back.
    return failure.reason ? tenderNotRecorded : tenderUnconfirmed;
  }
  return failure.status >= 500 ? tenderUnconfirmed : issue(failure);
}

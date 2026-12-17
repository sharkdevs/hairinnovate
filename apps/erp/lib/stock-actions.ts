"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Result } from "@hair/ui/forms";
import { call, issue, requirePerm, text } from "./api";
import { receiptSignInChanged, sameSignIn } from "./sign-in-guard";
export type StockOperation =
  | "adjust"
  | "transfer"
  | "count"
  | "supplier"
  | "purchase"
  | "receipt"
  | "threshold";
const operations = {
  adjust: ["inventory.adjust", "admin/inventory/adjustments"],
  transfer: ["inventory.transfer", "admin/inventory/transfers"],
  count: ["inventory.adjust", "admin/inventory/counts"],
  threshold: ["inventory.adjust", "admin/inventory/thresholds"],
  supplier: ["procurement.manage", "admin/procurement/suppliers"],
  purchase: ["procurement.manage", "admin/procurement/purchase-orders"],
  receipt: ["inventory.receive", "admin/inventory/receipts"],
};
export async function postStock(
  op: StockOperation,
  key: string,
  _: Result,
  f: FormData,
): Promise<Result> {
  const [permission, path] = operations[op];
  const u = await requirePerm(permission);
  if (op === "receipt" && !sameSignIn(f, u))
    return { error: receiptSignInChanged };
  const get = (k: string) => text(f, k, 500),
    n = (k: string) => (/^-?\d+$/.test(get(k)) ? Number(get(k)) : null);
  const variantId = get("variantId"),
    locationId = get("locationId"),
    reason = get("reason"),
    supplierId = get("supplierId"),
    quantity = n("quantity"),
    unitCost = get("unitCost");
  let data;
  switch (op) {
    case "threshold": {
      const clear = f.has("clear");
      const expectedThreshold = n("expected");
      const reorderThreshold = n("threshold");
      if (!clear && reorderThreshold === null)
        return { error: "Enter a whole number or choose to clear the level." };
      if (f.get("expected") !== "" && expectedThreshold === null)
        return { error: "Refresh and review the current reorder level." };
      data = {
        variantId,
        locationId,
        reason,
        expectedThreshold,
        reorderThreshold: clear ? null : reorderThreshold,
      };
      break;
    }
    case "adjust": {
      const bucket = get("bucket");
      if (bucket && bucket !== "AVAILABLE" && bucket !== "UNAVAILABLE")
        return { error: "Choose which stock this change affects." };
      data = {
        variantId,
        locationId,
        reason,
        quantityDelta: quantity,
        ...(bucket === "UNAVAILABLE" ? { bucket } : {}),
      };
      break;
    }
    case "transfer":
      data = {
        variantId,
        fromLocationId: locationId,
        toLocationId: get("destination"),
        reason,
        quantity,
      };
      break;
    case "count":
      data = {
        locationId,
        reason,
        lines: [
          {
            variantId,
            expectedOnHand: n("expected"),
            countedOnHand: n("counted"),
          },
        ],
      };
      break;
    case "supplier":
      data = { name: get("name") };
      break;
    case "purchase":
      data = {
        supplierId,
        locationId,
        lines: [{ variantId, quantity, ...(unitCost ? { unitCost } : {}) }],
      };
      break;
    case "receipt": {
      const orderId = get("orderId");
      if (f.has("orderId") && f.get("orderId") !== "" && !orderId)
        return {
          error: "Choose a purchase order or None for a direct delivery.",
        };
      data = {
        supplierId,
        locationId,
        ...(orderId ? { purchaseOrderId: orderId } : {}),
        deliveryReference: get("reference"),
        lines: [
          {
            variantId,
            accepted: n("accepted"),
            damaged: n("damaged"),
            short: n("short"),
            ...(unitCost ? { unitCost } : {}),
          },
        ],
      };
      break;
    }
  }
  try {
    await call(path, "POST", data, true, key);
  } catch (e) {
    return { error: issue(e) };
  }
  if (op === "threshold") {
    revalidatePath("/inventory");
    redirect(
      `/inventory?${new URLSearchParams({ q: get("sku"), locationId })}#balances`,
    );
  }
  if (op === "supplier")
    redirect(
      `/procurement?supplier=${encodeURIComponent(get("name").slice(0, 120))}`,
    );
  redirect(
    op === "purchase" || (op === "receipt" && f.get("source") === "procurement")
      ? "/procurement"
      : "/inventory",
  );
}

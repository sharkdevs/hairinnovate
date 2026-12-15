"use server";
import { redirect } from "next/navigation";
import type { Result } from "@hair/ui/forms";
import { call, issue, requirePerm, text } from "./api";
export type StockOperation =
  "adjust" | "transfer" | "count" | "supplier" | "purchase" | "receipt";
const operations = {
  adjust: ["inventory.adjust", "admin/inventory/adjustments"],
  transfer: ["inventory.transfer", "admin/inventory/transfers"],
  count: ["inventory.adjust", "admin/inventory/counts"],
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
  await requirePerm(permission);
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
    case "adjust":
      data = { variantId, locationId, reason, quantityDelta: quantity };
      break;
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
    case "receipt":
      data = {
        supplierId,
        locationId,
        ...(get("orderId") ? { purchaseOrderId: get("orderId") } : {}),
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
  try {
    await call(path, "POST", data, true, key);
  } catch (e) {
    return { error: issue(e) };
  }
  if (op === "supplier")
    redirect(
      `/procurement?supplier=${encodeURIComponent(get("name").slice(0, 120))}`,
    );
  redirect(
    op === "purchase" || (op === "receipt" && f.has("orderId"))
      ? "/procurement"
      : "/inventory",
  );
}

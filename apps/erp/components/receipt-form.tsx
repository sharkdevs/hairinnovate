import { randomUUID } from "node:crypto";
import type { ReactNode } from "react";
import type { PurchaseOrder, ReceiptOrder } from "@hair/contracts/stockroom";
import { Field, statusLabel } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { postStock } from "@/lib/stock-actions";
import { SIGN_IN_FIELD } from "@/lib/sign-in-guard";
import { SelectField, type Option } from "./stock-fields";
export function ReceiptForm({
  source,
  suppliers,
  variants,
  locations,
  orders,
  pager,
  costs,
  mark,
}: {
  source: "procurement" | "inventory";
  suppliers: Option[];
  variants: Option[];
  locations: Option[];
  orders: (PurchaseOrder | ReceiptOrder)[];
  pager?: ReactNode;
  costs: boolean;
  /** `openedBy` of the staff member viewing the page; the action posts nothing for another sign-in. */
  mark: string;
}) {
  // A PO may be older than the current supplier, location or SKU choice pages.
  const receiptSuppliers = new Map(suppliers.map((s) => [s.id, s]));
  const receiptVariants = new Map(variants.map((v) => [v.id, v]));
  const receiptLocations = new Map(locations.map((l) => [l.id, l]));
  const choices: (Option & { due: string[] })[] = [];
  for (const order of orders) {
    const due = order.lines.flatMap((line) => {
      const units =
        "outstanding" in line
          ? line.outstanding
          : line.quantity - line.receivedQuantity;
      if (units <= 0) return [];
      if (!receiptVariants.has(line.variantId))
        receiptVariants.set(line.variantId, {
          id: line.variantId,
          name: line.variant.sku,
        });
      return [`${line.variant.sku} (${units} outstanding)`];
    });
    if (!due.length) continue;
    receiptSuppliers.set(order.supplierId, {
      id: order.supplierId,
      name: order.supplier.name,
    });
    if (source === "inventory")
      receiptLocations.set(order.locationId, {
        id: order.locationId,
        name: order.location.name,
      });
    choices.push({
      id: order.id,
      name: `${order.supplier.name} · ${order.location.name} · ${due[0]}${due.length > 1 ? ` +${due.length - 1}` : ""} · ${order.id}`,
      due,
    });
  }
  const multiLine = choices.filter((o) => o.due.length > 1);
  return (
    <details id={source === "inventory" ? "orders" : undefined}>
      <summary>Record goods receipt</summary>
      {pager}
      <ActionForm
        key={choices.map((o) => o.id).join(",")}
        action={postStock.bind(null, "receipt", randomUUID())}
      >
        <input type="hidden" name="source" value={source} />
        <input type="hidden" name={SIGN_IN_FIELD} value={mark} />
        <SelectField
          label="Purchase order (optional)"
          name="orderId"
          optional
          options={choices}
        />
        <p className="muted">
          {choices.length
            ? "Match the supplier, receiving location and variant to the order. Choose None only for a direct delivery."
            : "No outstanding orders on this page. Check the filters before posting a direct delivery."}
        </p>
        {source === "inventory" && multiLine.length > 0 && (
          <details>
            <summary>Outstanding items on multi-line orders</summary>
            {multiLine.map((order) => (
              <div key={order.id}>
                <strong>{order.name}</strong>
                <ul>
                  {order.due.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </div>
            ))}
          </details>
        )}
        <div className="two">
          <SelectField
            label="Supplier"
            name="supplierId"
            options={[...receiptSuppliers.values()]}
          />
          <SelectField
            label="Receiving location"
            name="locationId"
            options={[...receiptLocations.values()]}
          />
          <SelectField
            label="Variant"
            name="variantId"
            options={[...receiptVariants.values()]}
          />
          {costs && (
            <Field label="Unit cost (optional)">
              <input type="number" name="unitCost" min="0" step=".01" />
            </Field>
          )}
          <Field label="Delivery reference">
            <input name="reference" maxLength={120} required />
          </Field>
        </div>
        <fieldset className="stock-receiving">
          <legend>Delivery breakdown</legend>
          <div className="three">
            {["accepted", "damaged", "short"].map((k) => (
              <Field key={k} label={`${statusLabel(k)} units`}>
                <input
                  name={k}
                  type="number"
                  defaultValue={0}
                  min={0}
                  required
                />
              </Field>
            ))}
          </div>
        </fieldset>
        <Submit>Post receipt</Submit>
      </ActionForm>
    </details>
  );
}

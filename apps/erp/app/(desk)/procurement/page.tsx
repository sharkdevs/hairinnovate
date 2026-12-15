import { randomUUID } from "node:crypto";
import { Empty, Field, Heading, localDate, statusLabel } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { call, has, requirePerm, type List } from "@/lib/api";
import { postStock } from "@/lib/stock-actions";
import { ReceiptForm } from "@/components/receipt-form";
import {
  SelectField,
  stockOptions,
  type Option,
} from "@/components/stock-fields";
type Po = {
  id: string;
  supplierId: string;
  locationId: string;
  createdAt: string;
  status: string;
  lines: { variantId: string; quantity: number; receivedQuantity: number }[];
};
export default async function Procurement() {
  const u = await requirePerm("procurement.manage");
  const [suppliers, orders, { variants, locations }] = await Promise.all([
    call<List<Option>>("admin/procurement/suppliers"),
    call<List<Po>>("admin/procurement/purchase-orders"),
    stockOptions(u),
  ]);
  const selection = (
    <>
      <SelectField
        label="Supplier"
        name="supplierId"
        options={suppliers.items}
      />
      <SelectField
        label="Receiving location"
        name="locationId"
        options={locations}
      />
      <SelectField label="Variant" name="variantId" options={variants} />
      {has(u, "cost.read") && (
        <Field label="Unit cost (optional)">
          <input type="number" name="unitCost" min="0" step=".01" />
        </Field>
      )}
    </>
  );
  return (
    <>
      <Heading eyebrow="Stockroom / Purchasing" title="Procurement">
        Track supplier orders and record what arrived.
      </Heading>
      <div className="stack">
        <details className="panel">
          <summary>Suppliers ({suppliers.items.length})</summary>
          <div className="stack">
            {suppliers.items.map((s) => (
              <p key={s.id}>{s.name}</p>
            ))}
            <ActionForm action={postStock.bind(null, "supplier", randomUUID())}>
              <Field label="Supplier name">
                <input name="name" required maxLength={160} />
              </Field>
              <Submit>Add supplier</Submit>
            </ActionForm>
          </div>
        </details>
        <details className="panel">
          <summary>Create purchase order</summary>
          <ActionForm action={postStock.bind(null, "purchase", randomUUID())}>
            {selection}
            <Field label="Units ordered">
              <input name="quantity" type="number" min={1} required />
            </Field>
            <Submit>Create purchase order</Submit>
          </ActionForm>
        </details>
        {has(u, "inventory.receive") && (
          <ReceiptForm
            suppliers={suppliers.items}
            variants={variants}
            locations={locations}
            orders={orders.items.map((o) => ({ id: o.id, name: o.id }))}
            costs={has(u, "cost.read")}
          />
        )}
        <section className="panel stack">
          <h2>Purchase orders</h2>
          {!orders.items.length && (
            <Empty title="No purchase orders yet">
              New orders will appear here.
            </Empty>
          )}
          {orders.items.map((o) => (
            <details key={o.id}>
              <summary>
                {suppliers.items.find((s) => s.id === o.supplierId)?.name ??
                  o.supplierId}{" "}
                · {statusLabel(o.status)} · {localDate(o.createdAt)}
              </summary>
              <p>Order {o.id}</p>
              {o.lines.map((l) => (
                <p key={l.variantId}>
                  {variants.find((v) => v.id === l.variantId)?.name ??
                    l.variantId}{" "}
                  · {l.receivedQuantity} of {l.quantity} received
                </p>
              ))}
            </details>
          ))}
        </section>
      </div>
    </>
  );
}

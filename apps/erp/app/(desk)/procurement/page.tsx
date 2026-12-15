import { randomUUID } from "node:crypto";
import { Empty, Field, Heading, localDate, statusLabel } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import type { GoodsReceipt, PurchaseOrder } from "@hair/contracts/stockroom";
import { has, requirePerm } from "@/lib/api";
import { postStock } from "@/lib/stock-actions";
import { ReceiptForm } from "@/components/receipt-form";
import { SelectField } from "@/components/stock-fields";
import {
  entryOptions,
  ReceiptHistory,
  StockFilters,
  stockQuery,
  type StockSearchParams,
} from "@/components/stock-registers";

export default async function Procurement({
  searchParams,
}: {
  searchParams: StockSearchParams;
}) {
  const u = await requirePerm("procurement.manage");
  const query = stockQuery("/procurement", await searchParams);
  const [options, orders, receipts] = await Promise.all([
    entryOptions(u, query),
    query.load<PurchaseOrder>("orders", "admin/procurement/purchase-orders"),
    has(u, "inventory.read")
      ? query.load<GoodsReceipt>("receipts", "admin/inventory/receipts")
      : null,
  ]);
  const { locations } = options;
  const suppliers = options.suppliers?.items ?? [];
  const variants = options.variants?.items ?? [];
  // An outstanding PO can outlive the current supplier and variant choice pages.
  const receiptSuppliers = new Map(suppliers.map((s) => [s.id, s]));
  const receiptVariants = new Map(variants.map((v) => [v.id, v]));
  const openOrders = orders.items
    .map((o) => ({
      ...o,
      lines: o.lines.filter((l) => l.quantity > l.receivedQuantity),
    }))
    .filter((o) => o.lines.length);
  for (const order of openOrders) {
    receiptSuppliers.set(order.supplierId, {
      id: order.supplierId,
      name: order.supplier.name,
    });
    for (const line of order.lines)
      if (!receiptVariants.has(line.variantId))
        receiptVariants.set(line.variantId, {
          id: line.variantId,
          name: line.variant.sku,
        });
  }
  const selection = (
    <>
      <SelectField label="Supplier" name="supplierId" options={suppliers} />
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
        <StockFilters query={query} options={options} />
        <details className="panel">
          <summary>Suppliers ({suppliers.length} on this page)</summary>
          <div className="stack">
            {suppliers.map((s) => (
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
            suppliers={[...receiptSuppliers.values()]}
            variants={[...receiptVariants.values()]}
            locations={locations}
            orders={openOrders.map((o) => ({
              id: o.id,
              name: `${o.supplier.name} · ${o.location.name} · ${o.lines[0].variant.sku}${o.lines.length > 1 ? ` +${o.lines.length - 1}` : ""} · ${o.id}`,
            }))}
            costs={has(u, "cost.read")}
          />
        )}
        <section className="panel stack" id="orders">
          <h2>Purchase orders</h2>
          <p>
            Open orders on this page are available for receiving. SKU filters
            show only matching lines.
          </p>
          {!orders.items.length && (
            <Empty title="No matching purchase orders">
              Review your filters or create a purchase order.
            </Empty>
          )}
          {orders.items.map((o) => (
            <details key={o.id}>
              <summary>
                {o.supplier.name} · {o.location.name} · {statusLabel(o.status)}{" "}
                · {localDate(o.createdAt)} Nairobi
              </summary>
              <p className="wrap-anywhere">
                Order {o.id} · {o.actor.name}
              </p>
              {o.lines.map((l) => (
                <p key={l.variantId}>
                  {l.variant.sku} · {l.receivedQuantity} of {l.quantity}{" "}
                  received
                  {has(u, "cost.read") &&
                    l.unitCost &&
                    ` · ${o.currency} ${l.unitCost} per unit`}
                </p>
              ))}
            </details>
          ))}
          {query.pager("orders", orders)}
        </section>
        {receipts && <ReceiptHistory query={query} receipts={receipts} />}
      </div>
    </>
  );
}

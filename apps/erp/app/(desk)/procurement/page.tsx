import { randomUUID } from "node:crypto";
import { Empty, Field, Money, localDate, statusLabel } from "@hair/ui";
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
  return (
    <div className="merch stockroom">
      <header className="merch-title">
        <h1>Procurement</h1>
        <a className="button secondary" href="#purchasing">
          Purchasing actions
        </a>
      </header>
      <nav className="merch-tabs" aria-label="Purchasing registers">
        <a href="#orders">Orders</a>
        <a href="#purchasing">Purchasing</a>
        {receipts && <a href="#receipts">Receipts</a>}
      </nav>
      <StockFilters query={query} options={options} />
      <section className="merch-section" id="orders">
        <h2>Purchase orders</h2>
        <p>
          Open orders on this page are available for receiving. SKU filters show
          only matching lines.
        </p>
        {orders.items.length ? (
          <div
            className="scroll-table"
            role="region"
            aria-label="Purchase orders"
            tabIndex={0}
          >
            <table className="stock-orders">
              <thead>
                <tr>
                  <th>Supplier</th>
                  <th>Location</th>
                  <th>SKU & receipts</th>
                  <th>Status</th>
                  <th>Ordered (Nairobi)</th>
                </tr>
              </thead>
              <tbody>
                {orders.items.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <b>{o.supplier.name}</b>
                      <details>
                        <summary>Order details</summary>
                        Order {o.id} · {o.actor.name}
                        {has(u, "cost.read") &&
                          o.lines.map(
                            (l) =>
                              l.unitCost && (
                                <div key={l.variantId}>
                                  {l.variant.sku} ·{" "}
                                  <Money
                                    currency={o.currency}
                                    amount={l.unitCost}
                                  />{" "}
                                  per unit
                                </div>
                              ),
                          )}
                      </details>
                    </td>
                    <td>{o.location.name}</td>
                    <td>
                      {o.lines.map((l) => (
                        <div className="stock-line" key={l.variantId}>
                          <b>{l.variant.sku}</b>
                          <div className="stock-progress">
                            <progress
                              aria-label={`Received units for ${l.variant.sku}`}
                              value={l.receivedQuantity}
                              max={l.quantity}
                            />
                            {l.receivedQuantity} of {l.quantity} received
                          </div>
                        </div>
                      ))}
                    </td>
                    <td>
                      <span className="merch-status" data-state={o.status}>
                        {statusLabel(o.status)}
                      </span>
                    </td>
                    <td>{localDate(o.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title="No matching purchase orders">
            Review your filters or create a purchase order.
          </Empty>
        )}
        {query.pager("orders", orders)}
      </section>
      <section className="merch-section" id="purchasing">
        <h2>Purchasing actions</h2>
        <div className="stock-actions">
          <details>
            <summary>Create purchase order</summary>
            <ActionForm action={postStock.bind(null, "purchase", randomUUID())}>
              <div className="two">
                <SelectField
                  label="Supplier"
                  name="supplierId"
                  options={suppliers}
                />
                <SelectField
                  label="Receiving location"
                  name="locationId"
                  options={locations}
                />
                <SelectField
                  label="Variant"
                  name="variantId"
                  options={variants}
                />
                <Field label="Units ordered">
                  <input name="quantity" type="number" min={1} required />
                </Field>
                {has(u, "cost.read") && (
                  <Field label="Unit cost (optional)">
                    <input type="number" name="unitCost" min="0" step=".01" />
                  </Field>
                )}
              </div>
              <Submit>Create purchase order</Submit>
            </ActionForm>
          </details>
          <details>
            <summary>Suppliers ({suppliers.length} on this page)</summary>
            <ul className="stock-suppliers">
              {suppliers.map((s) => (
                <li key={s.id}>{s.name}</li>
              ))}
            </ul>
            <ActionForm action={postStock.bind(null, "supplier", randomUUID())}>
              <Field label="Supplier name">
                <input name="name" required maxLength={160} />
              </Field>
              <Submit>Add supplier</Submit>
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
        </div>
      </section>
      {receipts && <ReceiptHistory query={query} receipts={receipts} />}
    </div>
  );
}

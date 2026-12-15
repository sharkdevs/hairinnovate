import { randomUUID } from "node:crypto";
import Link from "next/link";
import { Empty, Field, Heading, localDate, statusLabel } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import type {
  Balance,
  GoodsReceipt,
  Movement,
  ReconciledBalance,
} from "@hair/contracts/stockroom";
import { has, requirePerm } from "@/lib/api";
import { postStock } from "@/lib/stock-actions";
import { SelectField } from "@/components/stock-fields";
import { ReceiptForm } from "@/components/receipt-form";
import {
  entryOptions,
  ReceiptHistory,
  StockFilters,
  stockQuery,
  type StockSearchParams,
} from "@/components/stock-registers";

export default async function Inventory({
  searchParams,
}: {
  searchParams: StockSearchParams;
}) {
  const user = await requirePerm("inventory.read");
  const query = stockQuery("/inventory", await searchParams);
  const [options, stock, events, recon, receipts] = await Promise.all([
    entryOptions(user, query),
    query.load<Balance>("balances", "admin/inventory"),
    query.load<Movement>("movements", "admin/inventory/movements"),
    query.load<ReconciledBalance>(
      "reconciliation",
      "admin/inventory/reconciliation",
    ),
    query.load<GoodsReceipt>("receipts", "admin/inventory/receipts"),
  ]);
  const { locations, suppliers } = options;
  const balances = stock.items;
  const variants =
    options.variants?.items ??
    balances.map((b) => ({ id: b.variantId, name: b.sku }));
  const mismatches = recon.items.filter((r) => !r.matches);
  return (
    <>
      <Heading eyebrow="Stockroom / Operations" title="Inventory">
        Available units exclude current reservations and unavailable stock.
      </Heading>
      <div className="stack">
        <StockFilters query={query} options={options} />
        <nav className="actions" aria-label="Stock registers">
          <a href="#balances">Balances</a>
          <a href="#movements">Movements</a>
          <a href="#receipts">Receipts</a>
          <a href="#reconciliation">Reconciliation</a>
        </nav>
        {suppliers && (
          <ReceiptForm
            suppliers={suppliers.items}
            locations={locations}
            variants={variants}
            costs={has(user, "cost.read")}
          />
        )}
        <section className="panel stack" id="balances">
          <h2>
            {query.lowStock ? "Low stock by location" : "Stock by location"}
          </h2>
          <p>
            Low stock means available units are at or below the reorder level.
            Unset levels are excluded from alerts.
          </p>
          {balances.length ? (
            <div className="scroll-table">
              <table>
                <thead>
                  <tr>
                    {[
                      "SKU",
                      "Location",
                      "On hand",
                      "Reserved",
                      "Unavailable",
                      "Available",
                      "Reorder level",
                    ].map((v) => (
                      <th key={v}>{v}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {balances.map((b) => (
                    <tr key={b.variantId + b.locationId}>
                      <td>{b.sku}</td>
                      <td>{b.locationName}</td>
                      <td>{b.onHand}</td>
                      <td>{b.reserved}</td>
                      <td>{b.unavailable}</td>
                      <td>{b.available}</td>
                      <td>
                        {b.reorderThreshold ?? "Not set"}
                        {b.lowStock && (
                          <strong className="pill">Low stock</strong>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title={
                query.lowStock ? "No matching low stock" : "No stock balances"
              }
            >
              Check the filters or review the reorder levels for this location.
            </Empty>
          )}
          {query.pager("balances", stock)}
        </section>
        {has(user, "inventory.adjust") && balances.length > 0 && (
          <details className="panel">
            <summary>Edit reorder threshold</summary>
            <p>
              Choose a balance on this page. Zero warns only when no units are
              available. Changing a level never places an order.
            </p>
            {balances.map((b) => (
              <details key={b.variantId + b.locationId}>
                <summary>
                  {b.sku} · {b.locationName} · Level:{" "}
                  {b.reorderThreshold ?? "Not set"}
                </summary>
                <ActionForm
                  action={postStock.bind(null, "threshold", randomUUID())}
                >
                  <input type="hidden" name="sku" value={b.sku} />
                  <input type="hidden" name="variantId" value={b.variantId} />
                  <input type="hidden" name="locationId" value={b.locationId} />
                  <input
                    type="hidden"
                    name="expected"
                    value={b.reorderThreshold ?? ""}
                  />
                  <Field label="Reorder level (units)">
                    <input
                      name="threshold"
                      type="number"
                      min={0}
                      max={1000000}
                      step={1}
                      defaultValue={b.reorderThreshold ?? ""}
                      required={b.reorderThreshold === null}
                    />
                  </Field>
                  {b.reorderThreshold !== null && (
                    <label className="row">
                      <input type="checkbox" name="clear" /> Clear this reorder
                      level instead
                    </label>
                  )}
                  <Field label="Threshold reason">
                    <input name="reason" maxLength={500} required />
                  </Field>
                  <Submit>Save threshold</Submit>
                </ActionForm>
              </details>
            ))}
          </details>
        )}
        {has(user, "inventory.adjust") && (
          <details className="panel">
            <summary>Adjust stock</summary>
            <ActionForm action={postStock.bind(null, "adjust", randomUUID())}>
              <div className="two">
                <SelectField
                  label="Variant"
                  name="variantId"
                  options={variants}
                />
                <SelectField
                  label="Location"
                  name="locationId"
                  options={locations}
                />
              </div>
              <Field label="Stock affected">
                <select name="bucket" defaultValue="AVAILABLE">
                  <option value="AVAILABLE">
                    Available stock (on hand and available change together)
                  </option>
                  <option value="UNAVAILABLE">
                    Unavailable stock, such as damaged units (on hand and
                    unavailable change together)
                  </option>
                </select>
              </Field>
              <p className="muted">
                Choose unavailable stock to remove or add a damaged or
                quarantined unit, for example one returned to the supplier.
                Total on hand and unavailable change together, so sellable units
                stay the same. A reason is always recorded with your name.
              </p>
              <Field label="Quantity change (positive or negative)">
                <input
                  name="quantity"
                  type="number"
                  step={1}
                  min={-1000000}
                  max={1000000}
                  required
                />
              </Field>
              <Field label="Reason">
                <input name="reason" maxLength={500} required />
              </Field>
              <Submit>Record adjustment</Submit>
            </ActionForm>
          </details>
        )}
        {has(user, "inventory.adjust") && balances.length > 0 && (
          <details className="panel">
            <summary>Record a stock count</summary>
            <p>
              Choose the current balance, count physical units and record any
              difference.
            </p>
            {balances.map((b) => (
              <details key={b.variantId + b.locationId}>
                <summary>
                  {b.sku} · {b.locationName} · {b.onHand} on hand
                </summary>
                <ActionForm
                  action={postStock.bind(null, "count", randomUUID())}
                >
                  <input type="hidden" name="variantId" value={b.variantId} />
                  <input type="hidden" name="locationId" value={b.locationId} />
                  <input type="hidden" name="expected" value={b.onHand} />
                  <Field label="Counted units">
                    <input
                      type="number"
                      name="counted"
                      min={0}
                      step={1}
                      required
                    />
                  </Field>
                  <Field label="Count reason">
                    <input name="reason" maxLength={500} required />
                  </Field>
                  <Submit>Post count</Submit>
                </ActionForm>
              </details>
            ))}
          </details>
        )}
        {has(user, "inventory.transfer") && locations.length > 1 && (
          <details className="panel">
            <summary>Transfer stock</summary>
            <ActionForm action={postStock.bind(null, "transfer", randomUUID())}>
              <SelectField
                label="Variant"
                name="variantId"
                options={variants}
              />
              <div className="two">
                <SelectField
                  label="Source location"
                  name="locationId"
                  options={locations}
                />
                <SelectField
                  label="Destination location"
                  name="destination"
                  options={locations}
                />
              </div>
              <Field label="Units to transfer">
                <input
                  type="number"
                  name="quantity"
                  min={1}
                  max={1000000}
                  required
                />
              </Field>
              <Field label="Transfer reason">
                <input name="reason" maxLength={500} required />
              </Field>
              <Submit>Post transfer</Submit>
            </ActionForm>
          </details>
        )}
        <section className="panel stack" id="movements">
          <h2>Movement history</h2>
          {events.items.length ? (
            <div className="scroll-table">
              <table>
                <thead>
                  <tr>
                    <th>SKU & location</th>
                    <th>Movement</th>
                    <th>On hand change</th>
                    <th>Unavailable change</th>
                    <th>Reason</th>
                    <th>Source</th>
                    <th>Actor</th>
                    <th>Time (Nairobi)</th>
                  </tr>
                </thead>
                <tbody>
                  {events.items.map((e) => (
                    <tr key={e.id}>
                      <td>
                        {e.sku} · {e.locationName}
                      </td>
                      <td>{statusLabel(e.type)}</td>
                      <td>{e.quantityDelta}</td>
                      <td>{e.unavailableDelta}</td>
                      <td>{e.reason}</td>
                      <td>
                        {statusLabel(e.referenceType)}
                        {e.source && ` · ${e.source}`}
                        <details>
                          <summary>Reference</summary>
                          {e.referenceId}
                        </details>
                        {e.type === "ADJUSTMENT" && has(user, "audit.read") && (
                          <Link prefetch={false} href={`/audit?q=${e.id}`}>
                            View audit event
                          </Link>
                        )}
                      </td>
                      <td>{e.actorName ?? "No staff actor"}</td>
                      <td>{localDate(e.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="No movements">Posted changes appear here.</Empty>
          )}
          {query.pager("movements", events)}
        </section>
        <ReceiptHistory query={query} receipts={receipts} />
        <section className="panel stack" id="reconciliation">
          <h2>Ledger reconciliation</h2>
          {recon.items.length ? (
            <>
              <p>
                {recon.items.length - mismatches.length} of {recon.items.length}{" "}
                match on this reconciliation page only. The SKU and location
                filters apply; other pages are not included.
              </p>
              {mismatches.map((x) => (
                <div key={x.variantId + x.locationId} className="notice error">
                  <strong>
                    Review {x.sku} at {x.locationName}
                  </strong>
                  {x.missingBalance && (
                    <p>Missing balance. No physical quantity is implied.</p>
                  )}
                  <p>
                    On hand: {x.missingBalance ? "missing" : x.onHand} · Ledger:{" "}
                    {x.ledgerOnHand}
                  </p>
                  <p>
                    Reserved: {x.missingBalance ? "missing" : x.reserved} ·
                    Active holds: {x.activeReserved}
                  </p>
                  <p>
                    Unavailable: {x.missingBalance ? "missing" : x.unavailable}{" "}
                    · Ledger: {x.ledgerUnavailable}
                  </p>
                </div>
              ))}
              <details>
                <summary>Balances checked on this page</summary>
                {recon.items.map((x) => (
                  <p key={x.variantId + x.locationId}>
                    {x.sku} · {x.locationName} ·{" "}
                    {x.matches ? "Matches" : "Review"}
                  </p>
                ))}
              </details>
            </>
          ) : (
            <p>No matching balances, movements or holds on this page.</p>
          )}
          {query.pager("reconciliation", recon)}
        </section>
      </div>
    </>
  );
}

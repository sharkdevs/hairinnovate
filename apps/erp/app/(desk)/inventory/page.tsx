import { randomUUID } from "node:crypto";
import { Empty, Field, Heading, localDate, statusLabel } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { call, has, requirePerm, type List } from "@/lib/api";
import { postStock } from "@/lib/stock-actions";
import { SelectField, stockOptions } from "@/components/stock-fields";
import { ReceiptForm } from "@/components/receipt-form";

type Movement = {
  id: string;
  sku: string;
  locationId: string;
  type: string;
  quantityDelta: number;
  reason: string;
  createdAt: string;
};
export default async function Inventory({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const user = await requirePerm("inventory.read");
  const raw = (await searchParams).q,
    q = typeof raw === "string" ? raw.slice(0, 120) : "";
  const [{ balances, locations, variants }, events, recon] = await Promise.all([
    stockOptions(user, q),
    call<List<Movement>>("admin/inventory/movements"),
    call<List<{ matches: boolean; sku: string; locationId: string }>>(
      "admin/inventory/reconciliation?limit=200",
    ),
  ]);
  const loc = (id: string) => locations.find((l) => l.id === id)?.name ?? id;
  const suppliers = has(user, "inventory.receive")
    ? await call<List<{ id: string; name: string }>>(
        "admin/inventory/receipt-suppliers",
      )
    : null;
  return (
    <>
      <Heading eyebrow="Stockroom / Operations" title="Inventory">
        Available units exclude current reservations and unavailable stock.
      </Heading>
      <div className="stack">
        {suppliers && (
          <ReceiptForm
            suppliers={suppliers.items}
            locations={locations}
            variants={variants}
            costs={has(user, "cost.read")}
          />
        )}
        <form action="/inventory" className="row">
          <Field label="Find a product for stock entry">
            <input type="search" name="q" defaultValue={q} maxLength={120} />
          </Field>
          <button className="button secondary">Find product options</button>
        </form>
        <section className="panel stack">
          <h2>Stock by location</h2>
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
                    ].map((v) => (
                      <th key={v}>{v}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {balances.map((b) => (
                    <tr key={b.variantId + b.locationId}>
                      <td>{b.sku}</td>
                      <td>{loc(b.locationId)}</td>
                      <td>{b.onHand}</td>
                      <td>{b.reserved}</td>
                      <td>{b.unavailable}</td>
                      <td>{b.available}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="No stock balances">
              Balances appear when stock is recorded.
            </Empty>
          )}
        </section>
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
                  {b.sku} · {loc(b.locationId)} · {b.onHand} on hand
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
        <section className="panel stack">
          <h2>Movement history</h2>
          {events.items.length ? (
            <div className="scroll-table">
              <table>
                <thead>
                  <tr>
                    <th>SKU & location</th>
                    <th>Movement</th>
                    <th>Change</th>
                    <th>Reason</th>
                    <th>Time (Nairobi)</th>
                  </tr>
                </thead>
                <tbody>
                  {events.items.map((e) => (
                    <tr key={e.id}>
                      <td>
                        {e.sku} · {loc(e.locationId)}
                      </td>
                      <td>{statusLabel(e.type)}</td>
                      <td>{e.quantityDelta}</td>
                      <td>{e.reason}</td>
                      <td>{localDate(e.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="No movements">Posted changes appear here.</Empty>
          )}
        </section>
        <section className="panel stack">
          <h2>Ledger reconciliation</h2>
          <p>
            {recon.items.filter((x) => x.matches).length} of{" "}
            {recon.items.length} checked balances match the ledger.
          </p>
          {recon.items
            .filter((x) => !x.matches)
            .map((x) => (
              <p key={x.sku + x.locationId} className="notice error">
                Review {x.sku} at {loc(x.locationId)}.
              </p>
            ))}
        </section>
      </div>
    </>
  );
}

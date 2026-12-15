import Link from "next/link";
import { Empty, Field, Heading, Money, localDate, statusLabel } from "@hair/ui";
import { call, requirePerm, seg, type List } from "@/lib/api";
import type { Sale } from "@/lib/orders";
export default async function Orders({
  searchParams,
}: {
  searchParams: Promise<{ offset?: string; reference?: string }>;
}) {
  await requirePerm("orders.read");
  const query = await searchParams;
  const reference =
    typeof query.reference === "string"
      ? query.reference.trim().slice(0, 64)
      : "";
  const n = Math.max(
    0,
    Math.min(100000, Number.parseInt(query.offset ?? "0", 10) || 0),
  );
  const filter = reference ? `&reference=${encodeURIComponent(reference)}` : "";
  const r = await call<
    List<Sale & { receiptNumber: string | null }> & {
      nextOffset: number | null;
    }
  >(`admin/orders?offset=${n}${filter}`);
  return (
    <>
      <Heading eyebrow="Branch sales / Operations" title="Orders">
        Review branch orders, payments, receipts and fulfilment.
      </Heading>
      <section className="panel stack">
        <h2>Order register</h2>
        <form action="/orders" className="row">
          <Field label="Order or receipt reference">
            <input
              name="reference"
              type="search"
              defaultValue={reference}
              maxLength={64}
              placeholder="Enter the full HI- or RCT- reference"
            />
          </Field>
          <button className="button secondary">Find reference</button>
          {reference && <Link href="/orders">Clear search</Link>}
        </form>
        {r.items.length ? (
          <div className="scroll-table">
            <table>
              <thead>
                <tr>
                  {[
                    "Order",
                    "Receipt",
                    "Channel",
                    "Status",
                    "Total",
                    "Balance",
                    "Created (Nairobi)",
                  ].map((v) => (
                    <th key={v}>{v}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {r.items.map((o) => (
                  <tr key={o.id}>
                    <td>
                      <Link href={`/orders/${seg(o.id)}`}>{o.orderNumber}</Link>
                    </td>
                    <td>{o.receiptNumber ?? "—"}</td>
                    <td>{o.channel}</td>
                    <td>{statusLabel(o.status)}</td>
                    <td>
                      <Money amount={o.total} currency={o.currency} />
                    </td>
                    <td>
                      <Money amount={o.balance} currency={o.currency} />
                    </td>
                    <td>{localDate(o.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title={reference ? "No matching order" : "No orders"}>
            {reference
              ? "Check the full order or receipt reference for this branch."
              : "Sales and online orders will appear here."}
          </Empty>
        )}
        <div className="actions">
          {n > 0 && (
            <Link href={`/orders?offset=${Math.max(0, n - 30)}${filter}`}>
              Previous orders
            </Link>
          )}
          {r.nextOffset != null && (
            <Link href={`/orders?offset=${r.nextOffset}${filter}`}>
              Next orders
            </Link>
          )}
        </div>
      </section>
    </>
  );
}

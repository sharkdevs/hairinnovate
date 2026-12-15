import Link from "next/link";
import { Empty, Field, Heading, Money, localDate, statusLabel } from "@hair/ui";
import { call, requirePerm, seg, type List } from "@/lib/api";
import type { Params } from "@/lib/queue";
import {
  orderQuery,
  orderStatuses,
  readOrderFilters,
  type RegisterSale,
} from "@/lib/orders";
export default async function Orders({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  await requirePerm("orders.read");
  const filters = readOrderFilters(await searchParams);
  const { reference, status, offset: n } = filters;
  const href = (offset: number) => {
    const query = orderQuery(filters, offset);
    return query ? `/orders?${query}` : "/orders";
  };
  const r = await call<List<RegisterSale> & { nextOffset: number | null }>(
    `admin/orders?${orderQuery(filters)}`,
  );
  return (
    <>
      <Heading eyebrow="Branch sales / Operations" title="Orders">
        Review branch orders, payments, receipts and fulfilment.
      </Heading>
      <section className="panel stack">
        <h2>Order register</h2>
        {/* Remount on filter change: client navigation (Clear filters, back) does not re-apply a select's defaultValue. */}
        <form key={orderQuery(filters, 0)} action="/orders" className="row">
          <Field label="Order or receipt reference">
            <input
              name="reference"
              type="search"
              defaultValue={reference}
              maxLength={64}
              placeholder="Enter the full HI- or RCT- reference"
            />
          </Field>
          <Field label="Order status">
            <select name="status" defaultValue={status}>
              <option value="">All statuses</option>
              {orderStatuses.map((value) => (
                <option key={value} value={value}>
                  {statusLabel(value)}
                </option>
              ))}
            </select>
          </Field>
          <button className="button secondary">Find reference</button>
          {(reference || status) && <Link href="/orders">Clear filters</Link>}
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
                    "Payment",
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
                    <td>
                      {statusLabel(o.status)}
                      {o.status === "PENDING_PAYMENT" && o.expiresAt && (
                        <>
                          <br />
                          <small>
                            Hold ends{" "}
                            <time dateTime={o.expiresAt}>
                              {localDate(o.expiresAt)}
                            </time>{" "}
                            (Nairobi)
                          </small>
                        </>
                      )}
                    </td>
                    <td>{statusLabel(o.paymentStatus)}</td>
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
          <Empty
            title={reference || status ? "No matching order" : "No orders"}
          >
            {reference
              ? "Check the full order or receipt reference and status for this branch."
              : status
                ? "No branch orders have this status."
                : "Sales and online orders will appear here."}
          </Empty>
        )}
        <div className="actions">
          {n > 0 && (
            <Link href={href(Math.max(0, n - 30))}>Previous orders</Link>
          )}
          {r.nextOffset != null && (
            <Link href={href(r.nextOffset)}>Next orders</Link>
          )}
        </div>
      </section>
    </>
  );
}

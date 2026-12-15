import Link from "next/link";
import { Empty, Heading, Money, localDate, statusLabel } from "@hair/ui";
import { call, requirePerm, seg, type List } from "@/lib/api";
import type { Sale } from "@/lib/orders";
export default async function Orders({
  searchParams,
}: {
  searchParams: Promise<{ offset?: string }>;
}) {
  await requirePerm("orders.read");
  const n = Math.max(
    0,
    Math.min(
      100000,
      Number.parseInt((await searchParams).offset ?? "0", 10) || 0,
    ),
  );
  const r = await call<List<Sale> & { nextOffset: number | null }>(
    `admin/orders?offset=${n}`,
  );
  return (
    <>
      <Heading eyebrow="Branch sales / Operations" title="Orders">
        Review branch orders, payments, receipts and fulfilment.
      </Heading>
      <section className="panel stack">
        <h2>Order register</h2>
        {r.items.length ? (
          <div className="scroll-table">
            <table>
              <thead>
                <tr>
                  {[
                    "Order",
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
          <Empty title="No orders">
            Sales and online orders will appear here.
          </Empty>
        )}
        <div className="actions">
          {n > 0 && (
            <Link href={`/orders?offset=${Math.max(0, n - 30)}`}>
              Previous orders
            </Link>
          )}
          {r.nextOffset != null && (
            <Link href={`/orders?offset=${r.nextOffset}`}>Next orders</Link>
          )}
        </div>
      </section>
    </>
  );
}

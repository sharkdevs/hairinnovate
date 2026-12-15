import Link from "next/link";
import { Empty, Field, Heading, Money, localDate, statusLabel } from "@hair/ui";
import { call, has, requirePerm } from "@/lib/api";
import { reportRange } from "@/lib/reports";
type Data = {
  from: string;
  to: string;
  rows: {
    channel: string;
    currency: string;
    orderCount: number;
    gross: string;
    paid: string;
    refunded: string;
    net: string;
    collected: string;
    balance: string;
    reconciliationExceptions: number;
    cost?: string | null;
    margin?: string | null;
  }[];
};
export default async function Reports({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; costs?: string }>;
}) {
  const u = await requirePerm("reports.read"),
    q = await searchParams,
    range = reportRange(q),
    cost = q.costs === "1" && has(u, "cost.read");
  const r =
    range &&
    (await call<Data>(`admin/reports/sales${cost ? "/margin" : ""}?${range}`));
  return (
    <>
      <Heading eyebrow="Management / Branch performance" title="Sales reports">
        Review sales by order creation date, currency and channel. Pending and
        cancelled orders are excluded.
      </Heading>
      <div className="stack">
        {has(u, "orders.read") && (
          <Link className="quiet-link" href="/reports/payments">
            Payment review
          </Link>
        )}
        <form action="/reports" className="panel form">
          <div className="two">
            <Field label="From (Nairobi, inclusive)">
              <input type="date" name="from" defaultValue={q.from} />
            </Field>
            <Field label="To (Nairobi, inclusive)">
              <input type="date" name="to" defaultValue={q.to} />
            </Field>
          </div>
          {has(u, "cost.read") && (
            <label className="check">
              <input
                type="checkbox"
                name="costs"
                value="1"
                defaultChecked={cost}
              />
              Include restricted cost and margin
            </label>
          )}
          <button className="button">View report</button>
        </form>
        {r ? (
          <section className="panel stack">
            <p className="kicker">
              From {q.from || localDate(r.from)}{" "}
              {q.to
                ? `through ${q.to} (Nairobi, inclusive)`
                : `until ${localDate(r.to)} (Nairobi, end exclusive)`}
            </p>
            <h2 id="sales-by-channel">Sales by channel</h2>
            {r.rows.length ? (
              // Focusable so keyboard users can scroll the wide table on narrow screens.
              <div
                className="scroll-table"
                tabIndex={0}
                role="region"
                aria-labelledby="sales-by-channel"
              >
                <table className="report-table">
                  <thead>
                    <tr>
                      {[
                        "Channel",
                        "Orders",
                        "Gross",
                        "Paid",
                        "Refunded",
                        "Net sales",
                        "Collected",
                        "Balance",
                        "Exceptions",
                        ...(cost ? ["Cost", "Margin"] : []),
                      ].map((h) => (
                        <th key={h}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {r.rows.map((row) => (
                      <tr key={row.currency + row.channel}>
                        <th scope="row">{statusLabel(row.channel)}</th>
                        <td>{row.orderCount}</td>
                        {[
                          row.gross,
                          row.paid,
                          row.refunded,
                          row.net,
                          row.collected,
                          row.balance,
                        ].map((v, i) => (
                          <td key={i}>
                            <Money amount={v} currency={row.currency} />
                          </td>
                        ))}
                        <td>{row.reconciliationExceptions}</td>
                        {cost &&
                          [row.cost, row.margin].map((v, i) => (
                            <td key={i}>
                              {v != null ? (
                                <Money amount={v} currency={row.currency} />
                              ) : (
                                "Not available"
                              )}
                            </td>
                          ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty title="No completed sales in this period">
                Choose a different date range or check after branch sales are
                recorded.
              </Empty>
            )}
            <a
              className="quiet-link"
              href={`/reports/export?${new URLSearchParams({ from: q.from ?? "", to: q.to ?? "" })}`}
            >
              Download sales CSV (no cost data)
            </a>
          </section>
        ) : (
          <p className="notice error" role="alert">
            Select a valid date range of up to 366 days.
          </p>
        )}
      </div>
    </>
  );
}

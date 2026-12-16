import Link from "next/link";
import { Field, Money, localDate, statusLabel } from "@hair/ui";
import { has, requirePerm } from "@/lib/api";
import { reportRange } from "@/lib/reports";
import { DownloadSales, readSales } from "@/components/branch-performance";
import { SalesOverview } from "@/components/sales-overview";
import styles from "@/components/dashboard.module.css";

export default async function Reports({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; costs?: string }>;
}) {
  const u = await requirePerm("reports.read"),
    q = await searchParams,
    range = [q.from, q.to].some(Array.isArray) ? null : reportRange(q),
    cost = q.costs === "1" && has(u, "cost.read");
  const result = range && (await readSales(range, cost));
  const r = typeof result === "string" ? null : result;
  const from = typeof q.from === "string" ? q.from : "";
  const to = typeof q.to === "string" ? q.to : "";
  return (
    <div className={styles.dashboard} id="overview">
      <header className={styles.header}>
        <div className={styles.line}>
          <h1>Sales reports</h1>
          <div className={styles.tools}>
            <a href="#filters" className={styles.control}>
              {from || to ? "Custom dates" : "Rolling 30 days"}
              <svg
                aria-hidden="true"
                width="14"
                height="14"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
              >
                <path d="m4 6 4 4 4-4" />
              </svg>
            </a>
            {r && <DownloadSales dates={{ from, to }} />}
          </div>
        </div>
        <nav className={styles.tabs} aria-label="Sales report sections">
          <a href="#overview" aria-current="page">
            Overview
          </a>
          <a href="#filters">Date range</a>
          {r && <a href="#sales-by-channel">Channels</a>}
          {has(u, "orders.read") && (
            <Link href="/reports/payments">Payment review</Link>
          )}
          <Link href="/">Branch dashboard</Link>
        </nav>
      </header>
      {r && <SalesOverview report={r} costs={cost} />}
      <div className={styles.section}>
        <form
          action="/reports"
          className={styles.filters}
          id="filters"
          key={`${from}-${to}-${cost}`}
        >
          <Field label="From (Nairobi, inclusive)">
            <input type="date" name="from" defaultValue={from} />
          </Field>
          <Field label="To (Nairobi, inclusive)">
            <input type="date" name="to" defaultValue={to} />
          </Field>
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
          <button className={styles.control}>View report</button>
        </form>
        {r ? (
          <>
            <p className={styles.muted}>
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
              <p>No completed sales in this period</p>
            )}
          </>
        ) : (
          <p className={styles.notice} role="alert">
            {typeof result === "string"
              ? result
              : "Select a valid date range of up to 366 days."}
          </p>
        )}
      </div>
    </div>
  );
}

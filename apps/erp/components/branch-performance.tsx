import Link from "next/link";
import { call, has, issue, StaffError, type Staff } from "@/lib/api";
import { reportRange } from "@/lib/reports";
import { periods, type SalesReport } from "./sales-metrics";
import { SalesOverview } from "./sales-overview";
import styles from "./dashboard.module.css";

type Dates = { from: string; to: string };

export function DownloadSales({ dates }: { dates: Dates }) {
  return (
    <a
      className={styles.icon}
      href={`/reports/export?${new URLSearchParams(dates)}`}
      aria-label="Download sales CSV (no cost data)"
      title="Download sales CSV (no cost data)"
    >
      <svg
        aria-hidden="true"
        width="17"
        height="17"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
      >
        <path d="M12 3v12m-5-5 5 5 5-5M4 14v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5" />
      </svg>
    </a>
  );
}

export function DashboardHeading({
  user,
  period,
  dates,
}: {
  user: Staff;
  period: string;
  dates: Dates | null;
}) {
  const reporting = has(user, "reports.read");
  const reports = dates ? `/reports?${new URLSearchParams(dates)}` : "/reports";
  return (
    <header className={styles.header}>
      <div className={styles.line}>
        <h1>Dashboard</h1>
        {reporting && (
          <div className={styles.tools}>
            <details key={period} className={styles.picker}>
              <summary className={styles.control}>
                {periods.find(([value]) => value === period)?.[1] ??
                  "Select period"}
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
              </summary>
              <div>
                {periods.map(([value, label]) => (
                  <Link
                    href={`/?period=${value}`}
                    key={value}
                    aria-current={value === period ? "true" : undefined}
                  >
                    {label}
                  </Link>
                ))}
                <Link href={`${reports}#filters`}>Custom dates</Link>
              </div>
            </details>
            {dates && <DownloadSales dates={dates} />}
            <Link
              className={styles.icon}
              href={`${reports}#filters`}
              aria-label="Change reporting dates or inspect reconciliation"
              title="Sales report filters"
            >
              <svg
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
              >
                <path d="M3 7h4m5 0h9M3 17h9m5 0h4" />
                <circle cx="9.5" cy="7" r="2.5" />
                <circle cx="14.5" cy="17" r="2.5" />
              </svg>
            </Link>
          </div>
        )}
      </div>
      <nav className={styles.tabs} aria-label="Dashboard sections">
        <a href="#overview" aria-current="page">
          Overview
        </a>
        {reporting && <a href="#operations">Operations</a>}
        {(has(user, "services.manage") || has(user, "services.work")) && (
          <a href="#workload">Workload</a>
        )}
        {reporting && dates && <a href="#sources">Order sources</a>}
        {reporting && <Link href={reports}>Sales reports</Link>}
        {!reporting && has(user, "orders.read") && (
          <Link href="/orders">Order register</Link>
        )}
        {!reporting && has(user, "inventory.read") && (
          <Link href="/inventory">Stock by location</Link>
        )}
      </nav>
    </header>
  );
}

export function LoadingSales() {
  return (
    <div role="status" className={styles.loading}>
      Loading branch sales…
    </div>
  );
}

export async function readSales(range: URLSearchParams, cost = false) {
  try {
    return await call<SalesReport>(
      `admin/reports/${cost ? "sales/margin" : "overview"}?${range}`,
    );
  } catch (error) {
    if (!(error instanceof StaffError)) throw error;
    return `Sales are unavailable. ${issue(error)}`;
  }
}

export async function BranchPerformance({ dates }: { dates: Dates }) {
  const range = reportRange(dates);
  const report = range && (await readSales(range));
  if (!report || typeof report === "string")
    return (
      <p id="sources" role="alert" className={styles.notice}>
        {report ?? "Select a valid date range."}{" "}
        <Link href="/reports">Open sales reports</Link>
      </p>
    );
  return (
    <>
      <SalesOverview report={report} />
      <section id="sources" className={styles.section}>
        <h2>Where orders came from</h2>
        <p className={styles.muted}>
          {dates.from} through {dates.to} (Nairobi, inclusive). The top ten
          sources and campaigns per currency and contact type. Shop landings and
          manually linked enquiries can overlap; counts do not add sales or
          imply commission.
        </p>
        {report.attribution?.length ? (
          <div
            className="scroll-table"
            role="region"
            aria-label="Order sources and campaigns"
            tabIndex={0}
          >
            {/* Keep the native roles when narrow rows switch to a grid. */}
            <table className={styles.sources} role="table">
              <thead role="rowgroup">
                <tr role="row">
                  <th>Contact type</th>
                  <th>Source</th>
                  <th>Campaign</th>
                  <th>Currency</th>
                  <th>Distinct orders</th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                {report.attribution.map((r) => (
                  <tr
                    role="row"
                    key={JSON.stringify([
                      r.kind,
                      r.currency,
                      r.source,
                      r.campaign,
                    ])}
                  >
                    <th scope="row" role="rowheader">
                      {r.kind === "LANDING" ? "Shop landing" : "Manual enquiry"}
                    </th>
                    <td role="cell" className={styles.sourceField}>
                      <span className={styles.mobileLabel} aria-hidden="true">
                        Source
                      </span>
                      <span title={r.source ?? undefined}>
                        {r.source ?? "Untagged"}
                      </span>
                    </td>
                    <td role="cell" className={styles.sourceField}>
                      <span className={styles.mobileLabel} aria-hidden="true">
                        Campaign
                      </span>
                      <span title={r.campaign ?? undefined}>
                        {r.campaign ?? "Not recorded"}
                      </span>
                    </td>
                    <td role="cell">{r.currency}</td>
                    <td role="cell">
                      <span className={styles.mobileLabel} aria-hidden="true">
                        Orders:{" "}
                      </span>
                      {r.orderCount}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>
            {report.attribution
              ? "No landing or assisted order records for this period."
              : "Order sources are unavailable."}
          </p>
        )}
      </section>
    </>
  );
}

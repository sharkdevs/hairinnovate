import { localDate, statusLabel } from "@hair/ui";
import {
  cents,
  change,
  currencySales,
  type SalesReport,
} from "./sales-metrics";
import { SalesTrend } from "./sales-trend";
import styles from "./dashboard.module.css";

type Sales = ReturnType<typeof currencySales>[number];
const metrics = [
  ["gross", "Gross sales"],
  ["collected", "Net collected"],
  ["refunded", "Approved refunds"],
  ["balance", "Outstanding balance"],
] as const;

function Amount({ value, currency }: { value: string; currency?: string }) {
  const [whole, fraction] = value.split(".");
  return (
    <span className={styles.amount}>
      {currency && `${currency} `}
      {whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}
      <span>.{fraction}</span>
    </span>
  );
}

function Comparison({
  current,
  previous,
  decrease,
  period,
}: {
  current: string;
  previous?: string;
  decrease: boolean;
  period: string;
}) {
  if (!previous) return <span>No prior orders</span>;
  const percent = change(current, previous);
  if (percent === null) return <span>Prior amount: {previous}</span>;
  const up = cents(current) > cents(previous);
  return (
    <span className={styles.delta}>
      {period}
      {percent === "0%" ? (
        <span>Unchanged</span>
      ) : (
        <span className={up !== decrease ? styles.favourable : styles.adverse}>
          <svg
            aria-hidden="true"
            width="14"
            height="12"
            viewBox="0 0 16 12"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <path
              d={
                up ? "M1 10l5-5 3 3 6-6m-5 0h5v5" : "M1 2l5 5 3-3 6 6m-5 0h5V5"
              }
            />
          </svg>
          <span className={styles.sr}>{up ? "Up " : "Down "}</span>
          {percent}
        </span>
      )}
    </span>
  );
}

function Channels({ sales }: { sales: Sales }) {
  const { channels, currency, gross } = sales;
  return (
    <section className={styles.lower}>
      <h2>Channel performance</h2>
      <div className={styles.channel} aria-hidden="true">
        <span>Channel</span>
        <span>Orders</span>
        <span>Sales share</span>
        <span>Gross ({currency})</span>
      </div>
      {channels.map((row) => (
        <div className={styles.channel} key={row.channel}>
          <span>
            <svg
              aria-hidden="true"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinejoin="round"
            >
              <path
                d={
                  row.channel === "POS"
                    ? "M5 3h14l3 6H2l3-6ZM4 9v12h16V9M9 21v-7h6v7"
                    : row.channel === "TRADE"
                      ? "m2 7 10-5 10 5v10l-10 5-10-5ZM2 7l10 5 10-5M12 12v10M7 4.5l10 5V14"
                      : "M3 7h18l-1 14H4L3 7Zm5 2V6a4 4 0 0 1 8 0v3"
                }
              />
            </svg>
            {row.channel === "POS" ? "POS" : statusLabel(row.channel)}
          </span>
          <span>
            <span className={styles.sr}>Orders: </span>
            {row.orderCount}
          </span>
          {cents(gross) > 0n ? (
            <span>
              <span className={styles.sr}>Sales share: </span>
              {share(row.gross, gross)}
              <span className={styles.track} aria-hidden="true">
                <span
                  style={{
                    width: `${(100 * Number(row.gross)) / Number(gross)}%`,
                  }}
                />
              </span>
            </span>
          ) : (
            <span>—</span>
          )}
          <span>
            <span className={styles.sr}>Gross sales in {currency}: </span>
            <Amount value={row.gross} />
          </span>
        </div>
      ))}
      <details className={styles.more}>
        <summary
          className={styles.icon}
          aria-label={`Net collected by channel in ${currency}`}
          title="Net collected by channel"
        >
          •••
        </summary>
        <h3>Net collected</h3>
        {channels.map((row) => (
          <div className={styles.line} key={row.channel}>
            {statusLabel(row.channel)}{" "}
            <Amount value={row.collected} currency={currency} />
          </div>
        ))}
      </details>
    </section>
  );
}

function share(amount: string, gross: string) {
  const value = cents(amount);
  const base = cents(gross);
  const percent = (value * 100n + base / 2n) / base;
  if (!percent && value) return "<1%";
  if (percent === 100n && value < base) return ">99%";
  return `${percent}%`;
}

function Structure({ sales }: { sales: Sales }) {
  const parts = metrics.slice(1).map(([key, label]) => ({
    key,
    label,
    value: sales[key],
  }));
  const valid =
    cents(sales.gross) > 0n && parts.every(({ value }) => cents(value) >= 0n);
  const widths = parts.map(({ value }) =>
    valid ? Number(value) / Number(sales.gross) : 0,
  );
  return (
    <section className={styles.lower}>
      <h2>Sales breakdown · {sales.currency}</h2>
      <div
        className={styles.structure}
        style={
          valid && widths.every((w) => w > 0.22)
            ? { gridTemplateColumns: widths.map((w) => `${w}fr`).join(" ") }
            : undefined
        }
      >
        {parts.map(({ key, label, value }) => (
          <div key={key}>
            <span>{label}</span>
            <Amount value={value} />
            {valid && <span>{share(value, sales.gross)}</span>}
          </div>
        ))}
        {valid && (
          <div className={styles.bar} aria-hidden="true">
            {parts.map(({ key, value }) => (
              <span
                key={key}
                hidden={!cents(value)}
                style={{ flexGrow: Number(cents(value)) }}
              />
            ))}
          </div>
        )}
      </div>
      <details className={styles.more}>
        <summary
          className={styles.icon}
          aria-label={`How ${sales.currency} sales are calculated`}
          title="How sales are calculated"
        >
          •••
        </summary>
        <p>
          Gross sales include all accepted orders. Net collected is captured
          payments less approved refunds. Outstanding balance is gross sales
          less captured payments. The gap between the two lines combines the
          outstanding balance and approved refunds.
        </p>
      </details>
    </section>
  );
}

export function SalesOverview({
  report,
  costs = false,
}: {
  report: SalesReport;
  costs?: boolean;
}) {
  const sales = currencySales(report);
  const duration =
    (Date.parse(report.to) - Date.parse(report.from)) / 86_400_000;
  const period =
    duration === 1
      ? "vs prior day"
      : Number.isInteger(duration)
        ? `vs prior ${duration} days`
        : "vs prior period";
  if (!sales.length)
    return (
      <>
        <div className={styles.band}>
          {metrics.map(([key, label]) => (
            <div key={key}>
              {label}
              <strong>—</strong>
            </div>
          ))}
        </div>
        <div className={styles.empty}>
          <h2>No accepted sales in this branch and period.</h2>
          <p>Choose a different date range or check again after a sale.</p>
        </div>
      </>
    );
  return (
    <>
      {sales.map((group) => (
        <div key={group.currency}>
          <div className={styles.band}>
            {metrics.map(([key, label]) => (
              <div key={key}>
                {label}
                <strong>
                  <Amount value={group[key]} currency={group.currency} />
                </strong>
                {!costs &&
                  (report.previous ? (
                    <Comparison
                      current={group[key]}
                      previous={group.previous?.[key]}
                      decrease={key === "refunded" || key === "balance"}
                      period={period}
                    />
                  ) : (
                    <span>Comparison unavailable</span>
                  ))}
              </div>
            ))}
          </div>
          {!costs &&
            (group.days ? (
              <SalesTrend key={report.from + report.to} days={group.days} />
            ) : (
              <p className={styles.notice} role="status">
                Daily trends are unavailable for {group.currency}. Channel
                totals are shown below.
              </p>
            ))}
          {!costs && (
            <div className={styles.pair}>
              <Channels sales={group} />
              <Structure sales={group} />
            </div>
          )}
        </div>
      ))}
      <p className={styles.basis}>
        Sales by order creation date (Nairobi), excluding pending and cancelled
        orders.
        {report.previous &&
          ` Compared with ${localDate(report.previous.from)} to ${localDate(report.previous.to)} (end exclusive).`}
      </p>
    </>
  );
}

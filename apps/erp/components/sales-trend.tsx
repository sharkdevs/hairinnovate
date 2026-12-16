"use client";

import { useId, useMemo, useState } from "react";
import { cents, decimal, type Day } from "./sales-metrics";
import styles from "./dashboard.module.css";

const axis = new Intl.NumberFormat("en-KE", {
  notation: "compact",
  maximumSignificantDigits: 3,
});
const fullDate = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeZone: "UTC",
});
const shortDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const weekday = new Intl.DateTimeFormat("en-GB", {
  weekday: "short",
  timeZone: "UTC",
});
const gap = (day: Day) => decimal(cents(day.gross) - cents(day.collected));
const format = (amount: string) => amount.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

function plot(days: Day[]) {
  const values = days.flatMap((d) => [Number(d.gross), Number(d.collected)]);
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const span = high - low || 1;
  const x = (index: number) =>
    days.length > 1 ? (index * 100) / (days.length - 1) : 50;
  const y = (amount: string) => 100 - ((Number(amount) - low) * 100) / span;
  const ticks =
    high === low
      ? [0]
      : Array.from({ length: 5 }, (_, i) => low + (i * span) / 4);
  const points = days.map((day, index) => ({
    x: x(index) * 10,
    gross: y(day.gross),
    collected: y(day.collected),
  }));
  // Horizontal tangents keep each curve between the two real daily amounts.
  function line(key: "gross" | "collected", reverse = false) {
    const sequence = reverse ? [...points].reverse() : points;
    return sequence
      .map((point, i) => {
        if (!i) return `${reverse ? "L" : "M"}${point.x} ${point[key]}`;
        const prev = sequence[i - 1];
        const mid = (prev.x + point.x) / 2;
        return `C${mid} ${prev[key]} ${mid} ${point[key]} ${point.x} ${point[key]}`;
      })
      .join(" ");
  }
  return {
    x,
    y,
    ticks,
    gross: line("gross"),
    collected: line("collected"),
    back: line("collected", true),
  };
}

export function SalesTrend({ days }: { days: Day[] }) {
  const hatch = useId();
  const graph = useMemo(() => plot(days), [days]);
  const [index, select] = useState(() =>
    days.reduce(
      (best, d, i) => (cents(d.gross) > cents(days[best].gross) ? i : best),
      Math.floor(days.length / 2),
    ),
  );
  const [visible, show] = useState(true);
  const [expanded, expand] = useState(false);
  const day = days[index];
  const { currency, gross, collected } = day;
  const left = `${graph.x(index)}%`;
  const date = fullDate.format(new Date(day.date));
  const labelCount = Math.min(days.length, 7);
  return (
    <section className={styles.trend}>
      <div className={styles.line}>
        <h2>Sales and collections · {currency}</h2>
        <div className={styles.legend}>
          <span>Gross sales</span>
          <span>Net collected</span>
          <span>Gap</span>
          <button
            type="button"
            className={styles.icon}
            aria-expanded={expanded}
            aria-label={`Daily sales figures in ${currency}`}
            title="Daily sales figures"
            onClick={() => expand(!expanded)}
          >
            •••
          </button>
        </div>
      </div>
      <div className={styles.plot}>
        <div aria-hidden="true">
          {graph.ticks.map((tick) => (
            <div
              key={tick}
              className={styles.gridline}
              style={{ top: `${graph.y(String(tick))}%` }}
            >
              <span>{axis.format(tick)}</span>
            </div>
          ))}
          <svg
            viewBox="0 0 1000 100"
            preserveAspectRatio="none"
            width="100%"
            height="100%"
            className={styles.curves}
          >
            <defs>
              <pattern
                id={hatch}
                patternUnits="userSpaceOnUse"
                width="5"
                height="5"
              >
                <path d="M0 0L5 5" stroke="currentColor" strokeWidth="0.7" />
              </pattern>
            </defs>
            <path
              d={`${graph.gross} ${graph.back} Z`}
              fill={`url(#${hatch})`}
            />
            <path
              d={graph.gross}
              vectorEffect="non-scaling-stroke"
              fill="none"
              stroke="var(--violet)"
              strokeWidth="1.7"
            />
            <path
              d={graph.collected}
              vectorEffect="non-scaling-stroke"
              fill="none"
              stroke="var(--orange)"
              strokeWidth="1.6"
              strokeDasharray={
                days.every((d) => d.gross === d.collected) ? "5 5" : undefined
              }
            />
          </svg>
          <div className={styles.labels} data-week={days.length <= 7}>
            {Array.from({ length: labelCount }, (_, i) => {
              const offset = Math.round(
                (i * (days.length - 1)) / Math.max(1, labelCount - 1),
              );
              const value = days[offset].date;
              return (
                <span
                  key={value}
                  style={{ left: `${graph.x(offset)}%` }}
                  data-selected={visible && index === offset}
                >
                  {(days.length <= 7 ? weekday : shortDate).format(
                    new Date(value),
                  )}
                </span>
              );
            })}
          </div>
        </div>
        {days.length > 1 && (
          <input
            className={styles.inspector}
            type="range"
            min={0}
            max={days.length - 1}
            value={index}
            aria-label={`Inspect daily sales in ${currency}`}
            aria-valuetext={`${date}: gross sales ${gross}, net collected ${collected}, gap ${gap(day)}`}
            onFocus={() => show(true)}
            onPointerDown={() => show(true)}
            onKeyDown={(event) => show(event.key !== "Escape")}
            onChange={(event) => {
              select(event.currentTarget.valueAsNumber);
              show(true);
            }}
            onPointerMove={(event) => {
              if (event.pointerType !== "mouse") return;
              const rect = event.currentTarget.getBoundingClientRect();
              const ratio = Math.max(
                0,
                Math.min(1, (event.clientX - rect.left) / rect.width),
              );
              select(Math.round(ratio * (days.length - 1)));
              show(true);
            }}
          />
        )}
        {visible && (
          <>
            <div className={styles.marker} style={{ left }} aria-hidden="true">
              <span style={{ top: `${graph.y(gross)}%` }} />
              <span style={{ top: `${graph.y(collected)}%` }} />
            </div>
            <div
              className={styles.tooltip}
              style={{ left }}
              data-side={graph.x(index) >= 50 ? "left" : "right"}
            >
              <span>
                <span className={styles.sr}>Gross sales </span>
                {format(gross)}
              </span>
              <span>
                <span className={styles.sr}>Net collected </span>
                {format(collected)}
              </span>
              <span>
                <span className={styles.sr}>Gap </span>
                {format(gap(day))}
              </span>
              <time dateTime={day.date}>
                {weekday.format(new Date(day.date))} · {date}
              </time>
            </div>
          </>
        )}
      </div>
      {expanded && (
        <div
          className={`scroll-table ${styles.figures}`}
          role="region"
          aria-label={`Daily figures in ${currency}`}
          tabIndex={0}
        >
          <table>
            <thead>
              <tr>
                <th>Nairobi date</th>
                <th>Gross sales</th>
                <th>Net collected</th>
                <th>Gap</th>
              </tr>
            </thead>
            <tbody>
              {days.map((d) => (
                <tr key={d.date}>
                  <th scope="row">{d.date}</th>
                  <td>{format(d.gross)}</td>
                  <td>{format(d.collected)}</td>
                  <td>{format(gap(d))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

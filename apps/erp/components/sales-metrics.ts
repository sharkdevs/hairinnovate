export type Amounts = {
  currency: string;
  gross: string;
  collected: string;
  refunded: string;
  balance: string;
};
type Channel = Amounts & { channel: string; orderCount: number };
export type Day = Amounts & { date: string };
type Summary = {
  from: string;
  to: string;
  rows: Channel[];
  daily?: Day[];
  previous?: { rows: Amounts[] };
};
export type SalesReport = Omit<Summary, "rows" | "previous"> & {
  rows: (Channel & {
    paid: string;
    net: string;
    reconciliationExceptions: number;
    cost?: string | null;
    margin?: string | null;
  })[];
  previous?: { from: string; to: string; rows: Amounts[] };
  attribution?: {
    kind: "LANDING" | "MANUAL";
    currency: string;
    source: string | null;
    campaign: string | null;
    orderCount: number;
  }[];
};

const dayMs = 86_400_000;
const nairobiDay = (time: number) =>
  new Date(time + 3 * 60 * 60 * 1000).toISOString().slice(0, 10);

export const periods = [
  ["1", "Today"],
  ["7", "Last 7 days"],
  ["30", "Last 30 days"],
  ["90", "Last 90 days"],
] as const;

export function dashboardDates(period: string, now = new Date()) {
  if (!periods.some(([value]) => value === period)) return null;
  return {
    from: nairobiDay(+now - (Number(period) - 1) * dayMs),
    to: nairobiDay(+now),
  };
}

// Report money is always a fixed two-decimal string. Only chart coordinates
// and visual widths can afford floating point rounding.
export const cents = (value: string) => BigInt(value.replace(".", ""));

export function decimal(value: bigint) {
  const digits = (value < 0n ? -value : value).toString().padStart(3, "0");
  return `${value < 0n ? "-" : ""}${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

export function change(current: string, previous: string) {
  const delta = cents(current) - cents(previous);
  if (!delta) return "0%";
  const base = cents(previous);
  if (base <= 0n) return null;
  const tenths = ((delta < 0n ? -delta : delta) * 1000n + base / 2n) / base;
  if (!tenths) return "<0.1%";
  return `${tenths / 10n}${tenths % 10n ? `.${tenths % 10n}` : ""}%`;
}

const amounts = ["gross", "collected", "refunded", "balance"] as const;
function total(rows: Amounts[], key: (typeof amounts)[number]) {
  return decimal(rows.reduce((sum, row) => sum + cents(row[key]), 0n));
}

function dailySales(report: Summary, sums: Amounts) {
  const { currency } = sums;
  const rows = report.daily?.filter((row) => row.currency === currency);
  if (!rows?.length) return null;
  const start = Date.parse(nairobiDay(Date.parse(report.from)));
  const end = Date.parse(nairobiDay(Date.parse(report.to) - 1));
  const byDate = new Map(rows.map((row) => [row.date, row]));
  const days: Day[] = [];
  for (let time = start; time <= end; time += dayMs) {
    const date = new Date(time).toISOString().slice(0, 10);
    days.push(
      byDate.get(date) ?? {
        date,
        currency,
        gross: "0.00",
        collected: "0.00",
        refunded: "0.00",
        balance: "0.00",
      },
    );
  }
  // Don't mistake a missing or incomplete series for days without orders.
  return amounts.every((key) => total(days, key) === sums[key]) ? days : null;
}

export function currencySales(report: Summary) {
  return [...new Set(report.rows.map((row) => row.currency))].map(
    (currency) => {
      const channels = report.rows
        .filter((row) => row.currency === currency)
        .sort((a, b) => Number(cents(b.gross) - cents(a.gross)));
      const sums = {
        currency,
        gross: total(channels, "gross"),
        collected: total(channels, "collected"),
        balance: total(channels, "balance"),
        refunded: total(channels, "refunded"),
      };
      return {
        ...sums,
        channels,
        days: dailySales(report, sums),
        previous: report.previous?.rows.find(
          (row) => row.currency === currency,
        ),
      };
    },
  );
}

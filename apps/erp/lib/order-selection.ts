// Pure helpers for the order register's row selection and what it totals. Nothing here changes an
// order: a selection only decides which already-listed rows are summed or copied.

export type Selectable = {
  id: string;
  orderNumber: string;
  currency: string;
  total: string;
  paid: string;
  balance: string;
};
export type Selection = ReadonlySet<string>;
export type PageState = "none" | "some" | "all";

export function toggleOne(selected: Selection, id: string) {
  const next = new Set(selected);
  if (!next.delete(id)) next.add(id);
  return next;
}

export function pageState(selected: Selection, ids: readonly string[]) {
  const chosen = ids.filter((id) => selected.has(id)).length;
  const state: PageState =
    chosen === 0 ? "none" : chosen === ids.length ? "all" : "some";
  return state;
}

// Select the whole page, or clear it when every row on it is already chosen.
export function togglePage(selected: Selection, ids: readonly string[]) {
  const next = new Set(selected);
  if (pageState(selected, ids) === "all") for (const id of ids) next.delete(id);
  else for (const id of ids) next.add(id);
  return next;
}

// A selection never outlives its rows: ids that are no longer listed drop out. The same set comes
// back when nothing changed, so callers can keep their memoised values.
export function pruneSelection(selected: Selection, ids: readonly string[]) {
  const listed = new Set(ids);
  const kept = [...selected].filter((id) => listed.has(id));
  return kept.length === selected.size ? selected : new Set(kept);
}

const decimal = /^(-?)(\d+)(?:\.(\d+))?$/;

// Exact decimal addition on integers: money is never summed as floating point.
export function sumDecimals(values: readonly string[]) {
  const parsed = values.map((value) => decimal.exec(value.trim()));
  if (parsed.some((match) => !match)) return null;
  const scale = Math.max(2, ...parsed.map((match) => (match![3] ?? "").length));
  let sum = 0n;
  for (const match of parsed) {
    const [, sign, whole, fraction = ""] = match!;
    const units = BigInt(whole + fraction.padEnd(scale, "0"));
    sum += sign ? -units : units;
  }
  const digits = (sum < 0n ? -sum : sum).toString().padStart(scale + 1, "0");
  return `${sum < 0n ? "-" : ""}${digits.slice(0, -scale)}.${digits.slice(-scale)}`;
}

export type CurrencyTotals = {
  currency: string;
  orders: number;
  // Null only if the API sent a value that is not a plain decimal; callers show a dash, not a guess.
  total: string | null;
  paid: string | null;
  balance: string | null;
};

// One line per currency, in currency order, so amounts of different currencies are never added together.
export function totalsByCurrency(rows: readonly Selectable[]) {
  const groups = new Map<string, Selectable[]>();
  for (const row of rows)
    groups.set(row.currency, [...(groups.get(row.currency) ?? []), row]);
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, group]): CurrencyTotals => ({
      currency,
      orders: group.length,
      total: sumDecimals(group.map((row) => row.total)),
      paid: sumDecimals(group.map((row) => row.paid)),
      balance: sumDecimals(group.map((row) => row.balance)),
    }));
}

// Rows in the order they are listed, one reference per line, ready to paste into a note or a search.
export function referenceList(rows: readonly Selectable[]) {
  return rows.map((row) => row.orderNumber).join("\n");
}

export function selectionLabel(count: number) {
  return `${count} ${count === 1 ? "order" : "orders"} selected`;
}

export function copyNote(count: number, copied: boolean) {
  const noun = count === 1 ? "order reference" : "order references";
  return copied
    ? `Copied ${count} ${noun}.`
    : `Could not copy. Select the ${noun} below and copy them.`;
}

import type { RetailProduct } from "@hair/contracts";

export type SaleChoice = { id: string; name: string; sku: string };
export type SaleSearch =
  | { term: string; items: SaleChoice[]; hasMore: boolean }
  | { term: string; error: string };
export type SaleLine = { key: number; id: string };

// The shop projection already leaves out archived products and categories, unpriced or inactive options,
// research drafts and review records. Only identifiers and labels reach the register; the quote decides
// price, branch stock and customer eligibility.
export function saleChoices(
  products: Pick<RetailProduct, "name" | "variants">[],
): SaleChoice[] {
  return products.flatMap((p) =>
    p.variants.map((v) => ({ id: v.id, name: p.name, sku: v.sku })),
  );
}

// Results are replaced by each search; a line still offers the option it already holds.
export function lineOptions(
  results: SaleChoice[],
  picked: Record<string, SaleChoice>,
  lines: SaleLine[],
  line: SaleLine,
) {
  const own = line.id
    ? (results.find((c) => c.id === line.id) ?? picked[line.id])
    : undefined;
  const list =
    own && !results.some((c) => c.id === own.id) ? [own, ...results] : results;
  return list.filter(
    (c) => c.id === line.id || !lines.some((l) => l.id === c.id),
  );
}

// Only options still chosen on a line are remembered, so a register never accumulates old results.
export function keepPicked(
  picked: Record<string, SaleChoice>,
  lines: SaleLine[],
  chosen?: SaleChoice,
) {
  const next: Record<string, SaleChoice> = {};
  for (const { id } of lines) {
    const choice = chosen?.id === id ? chosen : picked[id];
    if (choice) next[id] = choice;
  }
  return next;
}

export function searchNote(term: string, shown: number, hasMore: boolean) {
  if (!shown)
    return term
      ? `No sellable item matches “${term}”. Check the name or SKU, or clear the search.`
      : "No sellable items are available. Published, priced options are needed to open a sale.";
  const found = `Found ${shown} sellable ${shown === 1 ? "option" : "options"}${term ? ` for “${term}”` : ""}.`;
  return hasMore
    ? `${found} More products match; narrow the search to see them.`
    : found;
}

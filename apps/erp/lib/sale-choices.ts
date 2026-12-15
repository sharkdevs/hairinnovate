export type SaleChoice = { id: string; name: string; sku: string };
type CatalogueProduct = {
  name: string;
  published: boolean;
  archived: boolean;
  variants: { id: string; sku: string; active?: boolean }[];
};

// The register offers published, unarchived products and their active options only. Price, stock and
// customer eligibility are still decided by the quote and sale API.
export function sellableChoices(products: CatalogueProduct[]): SaleChoice[] {
  return products
    .filter((p) => p.published && !p.archived)
    .flatMap((p) =>
      p.variants
        .filter((v) => v.active !== false)
        .map((v) => ({ id: v.id, name: p.name, sku: v.sku })),
    );
}

export function matchesTerm({ name, sku }: SaleChoice, term: string) {
  return `${name} ${sku}`.toLowerCase().includes(term.trim().toLowerCase());
}

// Options found by a later search are added without dropping or reordering the ones already known.
export function withChoices(known: SaleChoice[], found: SaleChoice[]) {
  const ids = new Set(known.map((c) => c.id));
  const added: SaleChoice[] = [];
  for (const c of found)
    if (!ids.has(c.id)) {
      ids.add(c.id);
      added.push(c);
    }
  return added.length ? [...known, ...added] : known;
}

export function searchNote(term: string, shown: number, hasMore: boolean) {
  if (!shown)
    return `No sellable item matches “${term}”. Check the name or SKU.`;
  return `Found ${shown} sellable ${shown === 1 ? "option" : "options"} for “${term}”.${
    hasMore ? " More products match; narrow the search to see them." : ""
  }`;
}

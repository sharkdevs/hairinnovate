// Keep SKU, retail price and availability on the same option, not a range or a product total.
export function shownVariant<T extends { sku: string; active?: boolean }>(
  variants: T[],
  search: string,
): T | undefined {
  const term = search.trim().toLowerCase();
  if (term) {
    const match =
      variants.find((v) => v.sku === search.trim()) ??
      variants.find((v) => v.sku.toLowerCase() === term) ??
      variants.find((v) => v.sku.toLowerCase().includes(term));
    if (match) return match;
  }
  return variants.find((v) => v.active !== false) ?? variants[0];
}

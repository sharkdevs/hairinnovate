"use server";
import { call, has, issue, requirePerm, type Product } from "./api";

export type VariantMatches =
  | { items: { id: string; name: string }[]; total: number; hasMore: boolean }
  | { error: string };
// Looks a SKU up by name or code without leaving the price-list form being filled in.
export async function searchVariants(term: string): Promise<VariantMatches> {
  const user = await requirePerm("trade.manage");
  if (!has(user, "prices.edit") || !has(user, "catalogue.read"))
    return { error: "Catalogue access is required to look up SKUs." };
  const query = new URLSearchParams({
    pageSize: "20",
    q: String(term).trim().slice(0, 80),
  });
  try {
    const r = await call<{ items: Product[]; total: number }>(
      `admin/products?${query}`,
    );
    const items = r.items.flatMap((p) =>
      p.archived
        ? []
        : p.variants.map((v) => ({ id: v.id, name: `${p.name} · ${v.sku}` })),
    );
    return { items, total: r.total, hasMore: r.total > r.items.length };
  } catch (e) {
    return { error: issue(e) };
  }
}

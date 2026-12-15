export type ShopQuery = {
  q?: string;
  category?: string | string[];
  texture?: string;
  page?: string;
};

export function shopFilters(query: ShopQuery) {
  const q = typeof query.q === "string" ? query.q.slice(0, 100) : "";
  const texture =
    typeof query.texture === "string" ? query.texture.trim().slice(0, 100) : "";
  const page = Math.max(
    1,
    Math.min(10000, Number.parseInt(query.page ?? "1", 10) || 1),
  );
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (texture) params.set("texture", texture);
  const clearCategoryHref = params.size ? `/shop?${params}` : "/shop";

  // Never truncate a malformed slug into a different, valid category.
  const category = query.category ?? "";
  const filters = { q, texture, page, clearCategoryHref };
  if (
    typeof category !== "string" ||
    category.length > 100 ||
    (category && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(category))
  )
    return { ...filters, category: "", params: null };
  if (category) params.set("category", category);
  params.set("page", String(page));
  return { ...filters, category, params };
}

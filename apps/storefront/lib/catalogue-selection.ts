import type { RetailProduct } from "@hair/contracts";
import { optionHref } from "@hair/shared";
import { withRevision } from "@hair/shared/option-revision";

export function detailHref(product: RetailProduct, texture?: string) {
  return `/shop/${encodeURIComponent(product.slug)}${texture ? `?${new URLSearchParams({ texture })}` : ""}`;
}

export function catalogueCard(
  product: RetailProduct,
  texture?: string,
  search?: string,
) {
  const q = search?.trim();
  const matches = q
    ? product.variants.filter((v) => v.sku.toLowerCase() === q.toLowerCase())
    : [];
  const exact =
    matches.find((v) => v.sku === q) ??
    (matches.length === 1 ? matches[0] : undefined);
  if (!exact) return { product, href: detailHref(product, texture) };
  return {
    product: { ...product, variants: [exact] },
    href: optionHref(product.slug, withRevision(product.name, exact)),
    exact,
  };
}

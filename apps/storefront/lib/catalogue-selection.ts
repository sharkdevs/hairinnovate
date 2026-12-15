import { createHash } from "node:crypto";
import type { RetailProduct, RetailVariant } from "@hair/contracts";
import { optionHref } from "./variant-sharing";

export function withRevision(name: string, option: RetailVariant) {
  const revision = createHash("sha256")
    .update(
      JSON.stringify([
        name,
        option.sku,
        Object.entries(option.attributes).sort(([a], [b]) =>
          a.localeCompare(b),
        ),
        option.price,
        option.currency,
      ]),
    )
    .digest("hex")
    .slice(0, 16);
  return { ...option, revision };
}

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

import { createHash } from "node:crypto";
import { notFound } from "next/navigation";
import { api, segment, ShopError, type Product } from "@/lib/api";
import { demoProduct } from "@/components/catalogue";
import { ProductOptions } from "@/components/product-options";
import { initialChoice, type SelectionQuery } from "@/lib/variant-sharing";

export default async function ProductDetail({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<SelectionQuery>;
}) {
  const { slug } = await params;
  const product = await api<Product>(`store/products/${segment(slug)}`).catch(
    (e) => {
      if (e instanceof ShopError && e.status === 404) notFound();
      throw e;
    },
  );
  const variants = product.variants.map((v) => ({
    ...v,
    // Detect catalogue edits without embedding a stale price or description in a shared URL.
    revision: createHash("sha256")
      .update(
        JSON.stringify([
          product.name,
          v.sku,
          Object.entries(v.attributes).sort(([a], [b]) => a.localeCompare(b)),
          v.price,
          v.currency,
        ]),
      )
      .digest("hex")
      .slice(0, 16),
  }));
  const initial = initialChoice(variants, await searchParams);
  return (
    <ProductOptions
      key={`${product.id}:${initial.id}:${initial.notice}`}
      product={{ ...product, variants }}
      initial={initial}
      sample={demoProduct(product)}
    />
  );
}

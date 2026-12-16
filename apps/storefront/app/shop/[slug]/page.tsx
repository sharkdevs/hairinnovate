import { withRevision } from "@hair/shared/option-revision";
import { notFound } from "next/navigation";
import { api, segment, ShopError, type Product } from "@/lib/api";
import { demoProduct } from "@/components/catalogue";
import { catalogueSnapshot } from "@/lib/data-mode";
import { ProductOptions } from "@/components/product-options";
import { byLength } from "@/lib/hair-length";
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
  // Shoppers compare lengths shortest first; the API's own order is unchanged.
  const variants = byLength(product.variants).map((v) =>
    withRevision(product.name, v),
  );
  const initial = initialChoice(variants, await searchParams);
  return (
    <ProductOptions
      key={`${product.id}:${initial.id}:${initial.notice}`}
      product={{ ...product, variants }}
      initial={initial}
      sample={demoProduct(product)}
      counted={catalogueSnapshot()?.short}
    />
  );
}

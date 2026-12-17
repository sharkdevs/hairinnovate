import { withRevision } from "@hair/shared/option-revision";
import { notFound } from "next/navigation";
import { api, segment, ShopError, type Product } from "@/lib/api";
import { demoProduct } from "@/components/catalogue";
import { catalogueSnapshot } from "@/lib/data-mode";
import { ProductOptions } from "@/components/product-options";
import { ProductSkeleton } from "@/components/skeletons";
import { byLength } from "@/lib/hair-length";
import { Streamed, settleWithin, streamBudgetMs } from "@/lib/streaming";
import { initialChoice, type SelectionQuery } from "@/lib/variant-sharing";

export default async function ProductDetail({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<SelectionQuery>;
}) {
  const { slug } = await params;
  const query = await searchParams;
  const request = api<Product>(`store/products/${segment(slug)}`).catch((e) => {
    if (e instanceof ShopError && e.status === 404) return null;
    throw e;
  });
  const settled = await settleWithin(streamBudgetMs, { product: request });
  // A product known to be missing in time is a real 404 response.
  if (settled.product && !settled.product.value) notFound();
  return (
    <Streamed
      settled={settled.product}
      request={request}
      fallback={<ProductSkeleton />}
    >
      {(product) => {
        if (!product) notFound();
        // Shoppers compare lengths shortest first; the API's own order is unchanged.
        const variants = byLength(product.variants).map((v) =>
          withRevision(product.name, v),
        );
        const initial = initialChoice(variants, query);
        return (
          <ProductOptions
            key={`${product.id}:${initial.id}:${initial.notice}`}
            product={{ ...product, variants }}
            initial={initial}
            sample={demoProduct(product)}
            counted={catalogueSnapshot()?.short}
          />
        );
      }}
    </Streamed>
  );
}

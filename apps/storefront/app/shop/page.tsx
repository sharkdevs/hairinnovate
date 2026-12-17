import { Empty, Field, Heading } from "@hair/ui";
import Link from "next/link";
import { api, type Products, type Category } from "@/lib/api";
import { catalogueSnapshot } from "@/lib/data-mode";
import { shopFilters, type ShopQuery } from "@/lib/shop-filters";
import { Streamed, settleWithin, streamBudgetMs } from "@/lib/streaming";
import { ProductList } from "@/components/catalogue";
import { FiltersSkeleton, GridSkeleton } from "@/components/skeletons";
import {
  sortedTextures,
  type TextureIndex,
} from "@/components/texture-studies";

export const metadata = { title: "Shop" };
type Filters = ReturnType<typeof shopFilters>;
type Results = [Products | null, { items: Category[] }, TextureIndex];

export default async function Shop({
  searchParams,
}: {
  searchParams: Promise<ShopQuery>;
}) {
  const filters = shopFilters(await searchParams);
  const results: Promise<Results> = Promise.all([
    filters.params
      ? api<Products>(`store/products?${filters.params}`)
      : Promise.resolve(null),
    api<{ items: Category[] }>("store/categories"),
    api<TextureIndex>("store/textures"),
  ]);
  const settled = await settleWithin(streamBudgetMs, { results });
  const snapshot = catalogueSnapshot();
  return (
    <>
      <Heading title="The catalogue">
        Find your shape by category or texture. Each piece opens to its price,
        options and{" "}
        {snapshot
          ? `stock as counted on ${snapshot.label}.`
          : "current availability."}
      </Heading>
      <Streamed
        settled={settled.results}
        request={results}
        fallback={
          <div data-skeleton="" aria-busy="true">
            <FiltersSkeleton />
            <GridSkeleton count={8} />
          </div>
        }
      >
        {(data) => <Catalogue filters={filters} data={data} />}
      </Streamed>
    </>
  );
}

function Catalogue({
  filters: { q, category, texture, page, params, clearCategoryHref },
  data: [products, categories, textures],
}: {
  filters: Filters;
  data: Results;
}) {
  const missing =
    !!category && !categories.items.some((c) => c.slug === category);
  // The category index is capped; a matching product still proves visibility.
  const unavailable = !products || (missing && !products.total);
  function url(newPage: number) {
    const p = new URLSearchParams(params ?? undefined);
    p.set("page", String(newPage));
    return `/shop?${p}`;
  }
  const snapshot = catalogueSnapshot();
  return (
    <>
      <form
        className="filters"
        action="/shop"
        key={params?.toString() ?? clearCategoryHref}
      >
        <Field label="Search products">
          <input name="q" type="search" defaultValue={q} maxLength={100} />
        </Field>
        <Field label="Category">
          <select
            name="category"
            defaultValue={unavailable ? "" : category}
            required={unavailable}
            aria-invalid={unavailable || undefined}
            aria-describedby={unavailable ? "category-notice" : undefined}
          >
            {unavailable ? (
              <option value="" disabled>
                Category unavailable
              </option>
            ) : (
              <option value="">All categories</option>
            )}
            {missing && products?.total ? (
              <option value={category}>
                {products.items[0]?.category.name ?? category}
              </option>
            ) : null}
            {categories.items.map((c) => (
              <option key={c.id} value={c.slug}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Texture">
          <select name="texture" defaultValue={texture}>
            <option value="">All textures</option>
            {texture && !textures.items.some((t) => t.name === texture) && (
              <option>{texture}</option>
            )}
            {sortedTextures(textures.items).map((t) => (
              <option key={t.name}>{t.name}</option>
            ))}
          </select>
        </Field>
        <button className="button">Search</button>
      </form>
      {unavailable ? (
        <div id="category-notice" role="status">
          <Empty title="This category is unavailable">
            Choose another category above or{" "}
            <Link href={clearCategoryHref} className="quiet-link">
              clear the category filter
            </Link>{" "}
            to search across all categories.
          </Empty>
        </div>
      ) : (
        <>
          <section>
            <div className="section-head">
              <h2>
                {products.total} {products.total === 1 ? "product" : "products"}
              </h2>
              {(q || category || texture || page > 1) && (
                <Link href="/shop" className="quiet-link">
                  Clear filters
                </Link>
              )}
            </div>
            <ProductList
              items={products.items}
              texture={texture || undefined}
              search={q}
              counted={snapshot?.day}
            />
          </section>
          <nav className="actions mt-6" aria-label="Product pages">
            {page > 1 && (
              <Link className="button secondary" href={url(page - 1)}>
                Previous page
              </Link>
            )}
            {products.items.length > 0 &&
              page * (products.pageSize ?? 24) < products.total && (
                <Link href={url(page + 1)} className="button secondary">
                  Next page
                </Link>
              )}
          </nav>
        </>
      )}
    </>
  );
}

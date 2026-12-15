import { Field, Heading } from "@hair/ui";
import Link from "next/link";
import { api, type Products, type Category } from "@/lib/api";
import { ProductList } from "@/components/catalogue";
import {
  sortedTextures,
  type TextureIndex,
} from "@/components/texture-studies";

export const metadata = { title: "Shop" };
export default async function Shop({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    category?: string;
    texture?: string;
    page?: string;
  }>;
}) {
  const query = await searchParams;
  const q = typeof query.q === "string" ? query.q.slice(0, 100) : "";
  const category =
    typeof query.category === "string" ? query.category.slice(0, 120) : "";
  const texture =
    typeof query.texture === "string" ? query.texture.trim().slice(0, 100) : "";
  const page = Math.max(
    1,
    Math.min(10000, Number.parseInt(query.page ?? "1", 10) || 1),
  );
  const params = new URLSearchParams({ page: String(page) });
  if (q) params.set("q", q);
  if (category) params.set("category", category);
  if (texture) params.set("texture", texture);
  const [products, categories, textures] = await Promise.all([
    api<Products>(`store/products?${params}`),
    api<{ items: Category[] }>("store/categories"),
    api<TextureIndex>("store/textures"),
  ]);
  function url(newPage: number) {
    const p = new URLSearchParams(params);
    p.set("page", String(newPage));
    return `/shop?${p}`;
  }
  return (
    <>
      <Heading eyebrow="Hair Innovate / Shop" title="The catalogue">
        Find your shape by category or texture. Each piece opens to its price,
        options and current availability.
      </Heading>
      <form className="filters" action="/shop">
        <Field label="Search products">
          <input name="q" type="search" defaultValue={q} maxLength={100} />
        </Field>
        <Field label="Category">
          <select name="category" defaultValue={category}>
            <option value="">All categories</option>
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
  );
}

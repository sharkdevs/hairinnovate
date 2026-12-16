import Link from "next/link";
import { Empty, Money } from "@hair/ui";
import { notFound } from "next/navigation";
import {
  FilterChip,
  ProductStatus,
  SearchField,
} from "@/components/merchandise";
import { removeFilter } from "@/components/merchandise-filters";
import { shownVariant } from "./shown-variant";
import {
  call,
  has,
  requirePerm,
  seg,
  type Category,
  type Product,
  type List,
} from "@/lib/api";
export default async function Catalogue({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; category?: string; page?: string }>;
}) {
  const user = await requirePerm("catalogue.read");
  const raw = await searchParams;
  const q = String(raw.q ?? "")
    .trim()
    .slice(0, 100);
  const category = String(raw.category ?? "");
  if (
    category &&
    (category.length > 100 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(category))
  )
    notFound();
  const page = Math.min(10000, Math.max(1, parseInt(raw.page ?? "1", 10) || 1));
  const query = (n: number) =>
    new URLSearchParams({
      ...(q && { q }),
      ...(category && { category }),
      page: String(n),
    });
  const [{ items, total }, categories] = await Promise.all([
    call<{ items: Product[]; total: number }>(
      `admin/products?${query(page)}&pageSize=24`,
    ),
    call<List<Category>>("admin/categories"),
  ]);
  const selected = categories.items.find((c) => c.slug === category);
  const pages = Math.ceil(total / 24);
  return (
    <div className="merch">
      <header className="merch-title">
        <h1>Product catalogue</h1>
        <div className="actions">
          <Link className="button secondary" href="/catalogue/categories">
            Categories
          </Link>
          {has(user, "catalogue.manage") && (
            <Link className="button secondary" href="/catalogue/research">
              Research review
            </Link>
          )}
          {has(user, "catalogue.manage") && has(user, "prices.edit") && (
            <Link className="button" href="/catalogue/new">
              <span aria-hidden="true">+</span>
              New product
            </Link>
          )}
        </div>
      </header>
      <form
        key={JSON.stringify([q, category])}
        className="merch-tools"
        role="search"
        aria-label="Products"
        action="/catalogue"
      >
        <SearchField
          label="Search catalogue"
          value={q}
          maxLength={100}
          placeholder="Search by name, SKU or description"
        />
        <select name="category" aria-label="Category" defaultValue={category}>
          <option value="">All categories</option>
          {category && !selected && (
            <option value={category}>{category}</option>
          )}
          {categories.items.map((c) => (
            <option key={c.id} value={c.slug}>
              {c.name}
              {c.archived ? " (archived)" : ""}
            </option>
          ))}
        </select>
        <button className="button secondary">Search</button>
      </form>
      <div className="merch-tools">
        {q && (
          <FilterChip
            label={`Search: ${q}`}
            href={removeFilter("/catalogue", query(page), "q")}
          />
        )}
        {category && (
          <FilterChip
            label={`Category: ${selected?.name ?? category}`}
            href={removeFilter("/catalogue", query(page), "category")}
          />
        )}
        {(q || category) && <Link href="/catalogue">Clear filters</Link>}
        <span role="status" className="merch-total">
          {total} {total === 1 ? "product" : "products"}
        </span>
      </div>
      <section aria-label="Products">
        {!items.length ? (
          <Empty title="No products found">
            Try a different search or create a product if authorised.
          </Empty>
        ) : (
          <div className="merch-product merch-columns" aria-hidden="true">
            <span>Product</span>
            <span>Shown SKU</span>
            <span className="merch-number">Retail</span>
            <span className="merch-number">Available</span>
            <span>Status</span>
          </div>
        )}
        {items.map((p) => {
          const v = shownVariant(p.variants, q);
          return (
            <article className="merch-product" key={p.id}>
              <div className="merch-identity">
                <span
                  className="merch-mark"
                  aria-hidden="true"
                  data-tone={p.category.slug.charCodeAt(0) % 4}
                >
                  {Array.from(p.name)[0]}
                </span>
                <div>
                  <h2>
                    <Link href={`/catalogue/${seg(p.id)}`} prefetch={false}>
                      {p.name}
                    </Link>
                  </h2>
                  <p>
                    {p.category.name} · {p.variants.length}{" "}
                    {p.variants.length === 1 ? "option" : "options"}
                  </p>
                </div>
              </div>
              <span className="merch-sku">
                <span className="sr-only">Shown SKU: </span>
                {v?.sku ?? "No SKU"}
                {v?.active === false && (
                  <span className="merch-status">Inactive</span>
                )}
              </span>
              <span className="merch-number">
                <span className="sr-only">Retail: </span>
                {v ? <Money amount={v.price} currency={v.currency} /> : "—"}
              </span>
              <span className="merch-number">
                <span className="sr-only">Available: </span>
                {v ? v.available : "—"}{" "}
                <span className="merch-unit" aria-hidden="true">
                  available
                </span>
              </span>
              <ProductStatus product={p} />
            </article>
          );
        })}
      </section>
      <nav className="merch-pager" aria-label="Product pages">
        {page > 1 && (
          <Link href={`/catalogue?${query(page - 1)}`}>Previous page</Link>
        )}
        {!!items.length && (
          <span>
            Page {page} of {pages}
          </span>
        )}
        {page < pages && page < 10000 && (
          <Link href={`/catalogue?${query(page + 1)}`}>Next page</Link>
        )}
      </nav>
    </div>
  );
}

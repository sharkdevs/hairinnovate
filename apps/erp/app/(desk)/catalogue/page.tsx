import Link from "next/link";
import { Empty, Field, Heading } from "@hair/ui";
import {
  call,
  has,
  requirePerm,
  seg,
  type Product,
  type List,
} from "@/lib/api";
export default async function Catalogue({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const user = await requirePerm("catalogue.read");
  const { q = "", page = "1" } = await searchParams;
  const n = Math.max(1, parseInt(page, 10) || 1),
    params = new URLSearchParams({ page: String(n) });
  if (q) params.set("q", String(q).slice(0, 100));
  const result = await call<List<Product>>(`admin/products?${params}`);
  return (
    <>
      <Heading eyebrow="Merchandising / Catalogue" title="Product catalogue">
        Manage the product information customers see.
      </Heading>
      <div className="stack">
        <div className="actions">
          {has(user, "catalogue.manage") && has(user, "prices.edit") && (
            <Link className="button" href="/catalogue/new">
              New product
            </Link>
          )}
          <Link className="button secondary" href="/catalogue/categories">
            Categories
          </Link>
          {has(user, "catalogue.manage") && (
            <Link className="button secondary" href="/catalogue/research">
              Research review
            </Link>
          )}
        </div>
        <form className="row" action="/catalogue">
          <Field label="Search catalogue">
            <input name="q" type="search" defaultValue={q} maxLength={100} />
          </Field>
          <button className="button secondary">Search</button>
        </form>
        <section className="panel stack">
          <h2>Products</h2>
          {!result.items.length && (
            <Empty title="No products found">
              Try a different search or create a product if authorised.
            </Empty>
          )}
          {result.items.map((p) => (
            <article className="record" key={p.id}>
              <div>
                <h3>
                  <Link href={`/catalogue/${seg(p.id)}`}>{p.name}</Link>
                </h3>
                <p className="muted">
                  {p.category.name} · {p.variants.length}{" "}
                  {p.variants.length === 1 ? "option" : "options"}
                </p>
              </div>
              <span className="pill">
                {p.archived ? "Archived" : p.published ? "Published" : "Draft"}
              </span>
            </article>
          ))}
        </section>
        <div className="actions">
          {n > 1 && (
            <Link href={`/catalogue?q=${seg(q)}&page=${n - 1}`}>
              Previous page
            </Link>
          )}
          {!!result.items.length &&
            n * (result.pageSize ?? 24) < (result.total ?? 0) && (
              <Link href={`/catalogue?q=${seg(q)}&page=${n + 1}`}>
                Next page
              </Link>
            )}
        </div>
      </div>
    </>
  );
}

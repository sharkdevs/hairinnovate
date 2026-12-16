import Link from "next/link";
import { Empty } from "@hair/ui";
import {
  FilterChip,
  ProductStatus,
  SearchField,
} from "@/components/merchandise";
import { removeFilter } from "@/components/merchandise-filters";
import { call, has, requirePerm, seg } from "@/lib/api";

type Lead = {
  id: string;
  kind: "PRODUCT" | "SERVICE";
  name: string | null;
  source: string | null;
  priceConfidence: string | null;
  attributes: Record<string, string | number>;
  product: {
    id: string;
    name: string;
    published: boolean;
    archived: boolean;
  } | null;
};

export default async function Research({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; kind?: string; page?: string }>;
}) {
  const user = await requirePerm("catalogue.manage");
  const services = has(user, "services.manage");
  const params = await searchParams;
  const q = String(params.q ?? "")
    .trim()
    .slice(0, 120);
  const kind =
    params.kind === "PRODUCT" || (services && params.kind === "SERVICE")
      ? params.kind
      : "";
  const page = Math.min(
    10000,
    Math.max(1, parseInt(params.page ?? "1", 10) || 1),
  );
  const query = (n: number) =>
    new URLSearchParams({
      page: String(n),
      ...(q ? { q } : {}),
      ...(kind ? { kind } : {}),
    });
  const { items, total, pageSize } = await call<{
    items: Lead[];
    total: number;
    pageSize: number;
  }>(`admin/research-leads?${query(page)}`);
  return (
    <div className="merch">
      <div className="merch-tools">
        <Link href="/catalogue">Back to catalogue</Link>
      </div>
      <header className="merch-title">
        <h1>Research review</h1>
        <span className="merch-status">Private</span>
      </header>
      <p className="muted">
        These observations are not approved prices, stock or service terms.
        Confirm details with the merchant before using them.
      </p>
      {/* Remount when the applied filters change: a client-side reset (Show all leads) does not re-apply a select's defaultValue. */}
      <form
        key={JSON.stringify([q, kind])}
        className="merch-tools"
        role="search"
        aria-label="Research leads"
        action="/catalogue/research"
      >
        <SearchField
          label="Search research"
          value={q}
          placeholder="Name or source key"
        />
        {services && (
          <select name="kind" aria-label="Lead type" defaultValue={kind}>
            <option value="">All leads</option>
            <option value="PRODUCT">Products</option>
            <option value="SERVICE">Services</option>
          </select>
        )}
        <button className="button secondary">Search</button>
      </form>
      {(q || kind) && (
        <div className="merch-tools">
          {q && (
            <FilterChip
              label={`Search: ${q}`}
              href={removeFilter("/catalogue/research", query(page), "q")}
            />
          )}
          {kind && (
            <FilterChip
              label={kind === "PRODUCT" ? "Products" : "Services"}
              href={removeFilter("/catalogue/research", query(page), "kind")}
            />
          )}
        </div>
      )}
      {!items.length ? (
        <Empty title="No research found">
          <Link href="/catalogue/research">Show all leads</Link>
        </Empty>
      ) : (
        <p role="status" className="muted">
          {total} {total === 1 ? "lead" : "leads"} · Page {page} of{" "}
          {Math.ceil(total / pageSize)}
        </p>
      )}
      <div>
        {items.map(
          ({
            id,
            kind,
            name,
            source,
            priceConfidence,
            attributes,
            product,
          }) => (
            <article className="merch-lead" key={id}>
              <div>
                <h2>{name ?? "Unnamed lead"}</h2>
                {kind === "SERVICE" || !product ? (
                  <span className="merch-status">
                    {kind === "SERVICE" ? "Service" : "Unlinked product"}
                  </span>
                ) : (
                  <ProductStatus product={product} />
                )}
              </div>
              <dl>
                <div>
                  <dt>Source</dt>
                  <dd>{source ?? "Source unavailable"}</dd>
                </div>
                <div>
                  <dt>Price confidence</dt>
                  <dd>{priceConfidence ?? "Not recorded"}</dd>
                </div>
                {Object.entries(attributes).map(([key, value]) => (
                  <div key={key}>
                    <dt className="wrap-anywhere">{key}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              {kind === "SERVICE" && services ? (
                <Link href="/services/types" prefetch={false}>
                  Service setup
                </Link>
              ) : product && has(user, "catalogue.read") ? (
                <div className="row">
                  <Link href={`/catalogue/${seg(product.id)}`} prefetch={false}>
                    {product.published || product.archived
                      ? "View product"
                      : "Review draft"}
                  </Link>
                  {product.name !== name && (
                    <span className="muted wrap-anywhere">{product.name}</span>
                  )}
                </div>
              ) : null}
            </article>
          ),
        )}
      </div>
      <nav className="merch-pager" aria-label="Research pages">
        {page > 1 && (
          <Link href={`/catalogue/research?${query(page - 1)}`}>
            Previous page
          </Link>
        )}
        {page < 10000 && page * pageSize < total && (
          <Link href={`/catalogue/research?${query(page + 1)}`}>Next page</Link>
        )}
      </nav>
    </div>
  );
}

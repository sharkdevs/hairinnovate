import Link from "next/link";
import { notFound } from "next/navigation";
import { Empty, Field, localDate } from "@hair/ui";
import type { GoodsReceipt, RegisterPage } from "@hair/contracts/stockroom";
import { call, has, type List, type Staff } from "@/lib/api";
import type { Option } from "./stock-fields";

export type StockSearchParams = Promise<
  Record<string, string | string[] | undefined>
>;
const registers = {
  balances: "stock balances",
  movements: "movements",
  reconciliation: "reconciliation results",
  receipts: "receipts",
  orders: "purchase orders",
  suppliers: "suppliers",
  variants: "variant options",
};
type Register = keyof typeof registers;

export function stockQuery(
  path: "/inventory" | "/procurement",
  raw: Awaited<StockSearchParams>,
) {
  const params = new URLSearchParams();
  for (const key of ["q", "supplier", "product", "locationId"]) {
    const value = raw[key];
    if (typeof value === "string" && value.trim())
      params.set(key, value.trim().slice(0, 120));
  }
  function page(key: Register) {
    const value = raw[key];
    const number = typeof value === "string" ? Number(value) : 1;
    const limit = key === "variants" ? 100 : 20;
    const offset = (number - 1) * limit;
    if (!Number.isInteger(number) || offset < 0 || offset > 100000)
      return { number: 1, limit, offset: 0 };
    return { number, limit, offset };
  }
  for (const key of Object.keys(registers) as Register[]) {
    const { number } = page(key);
    if (number > 1) params.set(key, String(number));
  }
  const q = params.get("q") ?? "";
  const supplier = params.get("supplier") ?? "";
  const product = params.get("product") ?? q;
  const locationId = params.get("locationId") ?? "";
  const lowStock = path === "/inventory" && raw.lowStock === "true";
  if (lowStock) params.set("lowStock", "true");
  if (
    locationId &&
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(locationId)
  )
    notFound();
  function load<T>(key: Register, endpoint: string) {
    const { limit, offset } = page(key);
    const query = new URLSearchParams({
      limit: String(limit),
      offset: String(offset),
    });
    if (key === "suppliers") query.set("q", supplier);
    else if (key === "variants") query.set("q", product);
    else {
      query.set("q", q);
      if (locationId) query.set("locationId", locationId);
      if (lowStock && key === "balances") query.set("lowStock", "true");
      if (key === "orders" || key === "receipts")
        query.set("supplier", supplier);
    }
    return call<RegisterPage<T>>(`${endpoint}?${query}`);
  }
  function pager(key: Register, { hasMore }: { hasMore: boolean }) {
    const { number, limit, offset } = page(key);
    if (number === 1 && !hasMore) return null;
    const label = registers[key];
    function href(n: number) {
      const next = new URLSearchParams(params);
      next.set(key, String(n));
      return `${path}?${next}#${key}`;
    }
    return (
      <nav className="actions" aria-label={`${label} pages`}>
        {number > 1 && (
          <Link prefetch={false} href={href(number - 1)}>
            Previous {label}
          </Link>
        )}
        <span>Page {number}</span>
        {hasMore &&
          (offset + limit <= 100000 ? (
            <Link prefetch={false} href={href(number + 1)}>
              Next {label}
            </Link>
          ) : (
            <span>Narrow the search for further results.</span>
          ))}
      </nav>
    );
  }
  return { path, q, locationId, supplier, product, lowStock, load, pager };
}

type Query = ReturnType<typeof stockQuery>;

export async function entryOptions(user: Staff, query: Query) {
  const [locations, variants, suppliers] = await Promise.all([
    has(user, "inventory.read")
      ? call<List<Option>>("admin/inventory/locations?limit=200")
      : { items: [] },
    has(user, "catalogue.read") && has(user, "inventory.read")
      ? query.load<Option>("variants", "admin/inventory/variants")
      : null,
    query.path === "/procurement"
      ? query.load<Option>("suppliers", "admin/procurement/suppliers")
      : has(user, "inventory.receive")
        ? query.load<Option>("suppliers", "admin/inventory/receipt-suppliers")
        : null,
  ]);
  return { locations: locations.items, variants, suppliers };
}

export function StockFilters({
  query,
  options,
}: {
  query: Query;
  options: Awaited<ReturnType<typeof entryOptions>>;
}) {
  const { locations, variants, suppliers } = options;
  return (
    <section className="panel stack" id="variants">
      <h2>Find stock</h2>
      {/* Remount when the applied filters change: a client-side reset (Clear filters) does not re-apply a select's defaultValue. */}
      <form
        key={JSON.stringify([
          query.q,
          query.locationId,
          query.supplier,
          query.product,
          query.lowStock,
        ])}
        action={query.path}
        className="stack"
      >
        <div className="two">
          <Field label="Filter registers by SKU">
            <input
              type="search"
              name="q"
              defaultValue={query.q}
              maxLength={120}
            />
          </Field>
          <Field label="Filter registers by location">
            <select name="locationId" defaultValue={query.locationId}>
              <option value="">All branch locations</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
              {query.locationId &&
                !locations.some((l) => l.id === query.locationId) && (
                  <option value={query.locationId}>
                    Selected location not active here
                  </option>
                )}
            </select>
          </Field>
          {suppliers && (
            <Field label="Filter receipts and supplier options">
              <input
                type="search"
                name="supplier"
                defaultValue={query.supplier}
                maxLength={120}
              />
            </Field>
          )}
          {variants && (
            <Field label="Find a product for stock entry">
              <input
                type="search"
                name="product"
                defaultValue={query.product === query.q ? "" : query.product}
                placeholder="Product or SKU"
                maxLength={120}
              />
            </Field>
          )}
        </div>
        <div className="actions">
          {query.path === "/inventory" && (
            <label className="row">
              <input
                type="checkbox"
                name="lowStock"
                value="true"
                defaultChecked={query.lowStock}
              />
              Low stock only (balances)
            </label>
          )}
          <button className="button secondary">Apply filters</button>
          <Link href={query.path}>Clear filters</Link>
        </div>
      </form>
      {variants && (
        <>
          <p className="muted">
            Entry forms use the options on this page. Product search overrides
            the SKU filter for variant choices only.
          </p>
          {!variants.items.length && (
            <p role="status">
              No matching variants. Change your product search.
            </p>
          )}
          {query.pager("variants", variants)}
        </>
      )}
      {suppliers && (
        <div id="suppliers">
          {!suppliers.items.length && (
            <p role="status">No matching suppliers.</p>
          )}
          {query.pager("suppliers", suppliers)}
        </div>
      )}
    </section>
  );
}

export function ReceiptHistory({
  query,
  receipts,
}: {
  query: Query;
  receipts: RegisterPage<GoodsReceipt>;
}) {
  return (
    <section className="panel stack" id="receipts">
      <h2>Receipt history</h2>
      {!receipts.items.length && (
        <Empty title="No matching receipts">
          Review the filters or post a receipt.
        </Empty>
      )}
      {receipts.items.map((r) => (
        <article className="record" key={r.id}>
          <div className="wrap-anywhere">
            <h3>
              {r.supplier.name} · {r.deliveryReference}
            </h3>
            <p>
              {r.location.name} · {r.actor.name} · {localDate(r.createdAt)}{" "}
              Nairobi
            </p>
            {r.lines.map((l) => (
              <p key={l.variantId}>
                {l.variant.sku} · {l.accepted} accepted · {l.damaged} damaged ·{" "}
                {l.short} short
              </p>
            ))}
            <p className="muted">
              Receipt {r.id} ·{" "}
              {r.purchaseOrderId ? `PO ${r.purchaseOrderId}` : "Direct receipt"}
            </p>
          </div>
        </article>
      ))}
      {query.pager("receipts", receipts)}
    </section>
  );
}

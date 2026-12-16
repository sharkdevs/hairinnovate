import Link from "next/link";
import { notFound } from "next/navigation";
import { Empty, localDate } from "@hair/ui";
import type { GoodsReceipt, RegisterPage } from "@hair/contracts/stockroom";
import { call, has, type List, type Staff } from "@/lib/api";
import type { Option } from "./stock-fields";
import { FilterChip, SearchField } from "./merchandise";
import { removeFilter } from "./merchandise-filters";
import "./merchandise.css";
import "./stockroom.css";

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
  const product = params.get("product") ?? "";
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
    else if (key === "variants") query.set("q", product || q);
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
      <nav className="merch-pager" aria-label={`${label} pages`}>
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
  const documentPages: Register[] = [
    "balances",
    "movements",
    "reconciliation",
    "orders",
    "receipts",
  ];
  const without = (key: string, pages: Register[]) =>
    removeFilter(path, params, key, pages);
  const filters = {
    sku: without(
      "q",
      params.has("product") ? documentPages : [...documentPages, "variants"],
    ),
    location: without("locationId", documentPages),
    supplier: without("supplier", ["orders", "receipts", "suppliers"]),
    product: without("product", ["variants"]),
    lowStock: without("lowStock", ["balances"]),
  };
  return {
    path,
    q,
    locationId,
    supplier,
    product,
    lowStock,
    load,
    pager,
    filters,
  };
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
  const location = locations.find((l) => l.id === query.locationId);
  const { product } = query;
  return (
    <section className="stock-search" id="variants" aria-label="Find stock">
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
        className="merch-tools"
        role="search"
        aria-label="Filter registers"
      >
        <SearchField
          label="Filter registers by SKU"
          value={query.q}
          placeholder="Search by SKU"
        />
        <select
          name="locationId"
          aria-label="Filter registers by location"
          defaultValue={query.locationId}
        >
          <option value="">All branch locations</option>
          {locations.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
          {query.locationId && !location && (
            <option value={query.locationId}>
              Selected location not active here
            </option>
          )}
        </select>
        {suppliers && (
          <input
            type="search"
            aria-label="Filter receipts and supplier options"
            placeholder="Supplier"
            name="supplier"
            defaultValue={query.supplier}
            maxLength={120}
          />
        )}
        {variants && (
          <input
            type="search"
            aria-label="Find a product for stock entry"
            name="product"
            defaultValue={product}
            placeholder="Entry product or SKU"
            maxLength={120}
          />
        )}
        {query.path === "/inventory" && (
          <label className="check">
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
      </form>
      <div className="merch-tools">
        {query.q && (
          <FilterChip label={`SKU: ${query.q}`} href={query.filters.sku} />
        )}
        {query.locationId && (
          <FilterChip
            label={`Location: ${location?.name ?? "Not active here"}`}
            href={query.filters.location}
          />
        )}
        {query.supplier && (
          <FilterChip
            label={`Supplier: ${query.supplier}`}
            href={query.filters.supplier}
          />
        )}
        {product && (
          <FilterChip
            label={`Entry: ${product}`}
            href={query.filters.product}
          />
        )}
        {query.lowStock && (
          <FilterChip label="Low stock" href={query.filters.lowStock} />
        )}
      </div>
      {variants && (
        <>
          <p className="muted">
            Forms use this page’s options. Entry product overrides the SKU
            search for variant choices only.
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
    <section className="merch-section" id="receipts">
      <h2>Receipt history</h2>
      {!receipts.items.length && (
        <Empty title="No matching receipts">
          Review the filters or post a receipt.
        </Empty>
      )}
      {!!receipts.items.length && (
        <div
          className="scroll-table"
          tabIndex={0}
          role="region"
          aria-label="Receipt history"
        >
          <table>
            <thead>
              <tr>
                <th>Delivery</th>
                <th>Location</th>
                <th>SKU & units</th>
                <th>Received by</th>
                <th>Time (Nairobi)</th>
              </tr>
            </thead>
            <tbody>
              {receipts.items.map((r) => (
                <tr key={r.id}>
                  <td>
                    <b>{r.supplier.name}</b>
                    <div>{r.deliveryReference}</div>
                    <details>
                      <summary>Reference</summary>
                      Receipt {r.id} ·{" "}
                      {r.purchaseOrderId
                        ? `PO ${r.purchaseOrderId}`
                        : "Direct receipt"}
                    </details>
                  </td>
                  <td>{r.location.name}</td>
                  <td>
                    {r.lines.map((l) => (
                      <div className="stock-line" key={l.variantId}>
                        <b>{l.variant.sku}</b>
                        <div>
                          <span className="stock-positive">
                            {l.accepted} accepted
                          </span>{" "}
                          ·{" "}
                          <span
                            className={l.damaged ? "stock-negative" : undefined}
                          >
                            {l.damaged} damaged
                          </span>{" "}
                          · {l.short} short
                        </div>
                      </div>
                    ))}
                  </td>
                  <td>{r.actor.name}</td>
                  <td>{localDate(r.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {query.pager("receipts", receipts)}
    </section>
  );
}

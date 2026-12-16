import { storefrontOrigin } from "@hair/config";
import type { RetailProduct } from "@hair/contracts";
import { Pager, QueueControls } from "@/components/queue-controls";
import { call, StaffError } from "@/lib/api";
import { availableLinks } from "@/lib/product-links";
import { PAGE_SIZE, readQueue, type Params } from "@/lib/queue";
import { OptionPicker } from "./option-picker";

const keys = { q: "pq", status: "ps", offset: "po" };

async function searchProducts(q: string, offset: number) {
  const query = new URLSearchParams({
    q,
    page: String(1 + offset / PAGE_SIZE),
    pageSize: String(PAGE_SIZE),
  });
  try {
    const { items, total } = await call<{
      items: RetailProduct[];
      total: number;
    }>(`store/products?${query}`, "GET", undefined, false);
    return {
      items,
      total,
      offset,
      limit: PAGE_SIZE,
      hasMore: offset + items.length < total,
    };
  } catch (error) {
    if (error instanceof StaffError || error instanceof SyntaxError)
      return null;
    throw error;
  }
}

export async function ProductLinks({
  path,
  params,
}: {
  path: string;
  params: Params;
}) {
  const origin = storefrontOrigin(
    process.env.APP_ENV,
    process.env.STOREFRONT_URL,
  );
  const state = readQueue(params, keys, "ALL", ["ALL"]);
  const offset = Math.floor(state.offset / PAGE_SIZE) * PAGE_SIZE;
  const page = origin && state.q ? await searchProducts(state.q, offset) : null;
  return (
    <section className="care-section" aria-labelledby="product-links">
      <h2 id="product-links">Public product link</h2>
      {!origin ? (
        <p className="notice">
          Links unavailable. Ask an administrator to check the storefront
          address.
        </p>
      ) : (
        <>
          <p className="care-note-line">
            Copy a link to an in-stock retail option. Nothing is sent or
            reserved.
          </p>
          <QueueControls
            path={path}
            params={params}
            keys={keys}
            state={state}
            label="Find a public product"
            searchLabel="Product name or SKU"
            submitLabel="Search shop"
          />
          {state.q && !page && (
            <p role="alert" className="notice error">
              The shop catalogue is unavailable. Try the search again.
            </p>
          )}
          {page && (
            <>
              <OptionPicker
                key={`${state.q}:${offset}`}
                options={availableLinks(page.items, origin)}
              />
              <Pager
                path={path}
                params={params}
                keys={keys}
                page={page}
                noun="products"
              />
            </>
          )}
        </>
      )}
    </section>
  );
}

import { Empty, Field, Heading } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { notFound } from "next/navigation";
import Link from "next/link";
import { api, segment, ShopError, type Product } from "@/lib/api";
import { Plate } from "@/components/product-plate";
import { demoProduct } from "@/components/catalogue";
import { RetailMoney } from "@/components/retail-money";
import { productTexture } from "@/components/texture-studies";
import { addToCart } from "@/lib/cart-actions";

export default async function ProductDetail({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ texture?: string }>;
}) {
  const { slug } = await params;
  const product = await api<Product>(`store/products/${segment(slug)}`).catch(
    (e) => {
      if (e instanceof ShopError && e.status === 404) notFound();
      throw e;
    },
  );
  const query = await searchParams;
  const selected = typeof query.texture === "string" ? query.texture : "";
  const texture = productTexture(product, selected);
  const firstAvailable = product.variants.find((v) => v.available > 0);
  const initialOption = selected
    ? product.variants.find(
        (v) =>
          v.available > 0 &&
          v.attributes?.Texture?.toLowerCase() === selected.toLowerCase(),
      )
    : firstAvailable;
  return (
    <div className="stack">
      <p>
        <Link className="quiet-link" href="/shop">
          ← Back to catalogue
        </Link>
      </p>
      <div className="split product-detail">
        <div>
          <Plate
            eager
            media={product.media[0]}
            name={product.name}
            texture={texture}
          />
          {product.media.length > 1 && (
            <div className="thumbnails">
              {product.media.slice(1).map((m, i) => (
                <Plate
                  key={i}
                  name={product.name}
                  media={m}
                  texture={texture}
                />
              ))}
            </div>
          )}
        </div>
        <div>
          <Heading
            title={product.name}
            eyebrow={[product.category.name, texture]
              .filter(Boolean)
              .join(" / ")}
          >
            {product.description}
            {demoProduct(product) && (
              <p className="detail-sample">
                Synthetic catalogue sample, not client stock.
              </p>
            )}
          </Heading>
          <section className="stack">
            <h2>Product options</h2>
            {!product.variants.length ? (
              <Empty title="No options available">
                Please check the catalogue for another item.
              </Empty>
            ) : (
              <ActionForm action={addToCart}>
                <fieldset>
                  <legend>Select an option</legend>
                  {product.variants.map((v) => (
                    <label key={v.id} className="option">
                      <input
                        type="radio"
                        name="variantId"
                        value={v.id}
                        defaultChecked={v.id === initialOption?.id}
                        disabled={v.available < 1}
                        required
                      />
                      <span>
                        <strong>
                          {Object.entries(v.attributes ?? {})
                            .map(([k, val]) => `${k}: ${val}`)
                            .join(" · ") || v.sku}
                        </strong>
                        <small>
                          {v.sku} ·{" "}
                          <RetailMoney amount={v.price} currency={v.currency} />
                        </small>
                        <small>
                          {v.available > 0
                            ? `${v.available} available`
                            : "Unavailable"}
                        </small>
                      </span>
                    </label>
                  ))}
                </fieldset>
                <Field label="Quantity to add">
                  <input
                    name="quantity"
                    type="number"
                    defaultValue={1}
                    min={1}
                    max={999}
                    required
                  />
                </Field>
                <Submit disabled={!firstAvailable}>Add to bag</Submit>
              </ActionForm>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

import { Empty } from "@hair/ui";
import { mediaForTexture } from "@hair/shared";
import Link from "next/link";
import type { Product } from "@/lib/api";
import { catalogueCard } from "@/lib/catalogue-selection";
import {
  advertisedOption,
  labelledOptions,
  optionCount,
} from "@/lib/option-label";
import { Plate } from "./product-plate";
import { QuickAdd } from "./quick-add";
import { isHairProduct, productTexture } from "./texture-studies";
import { RetailMoney } from "./retail-money";

export function demoProduct(product: Product) {
  return (
    product.slug.startsWith("sample-") &&
    product.variants.some((v) => v.sku.startsWith("SYN-"))
  );
}

function options(product: Product, texture?: string) {
  return texture
    ? product.variants.filter(
        (v) => v.attributes?.Texture?.toLowerCase() === texture.toLowerCase(),
      )
    : product.variants;
}

export function ProductStock({
  product,
  texture,
  counted,
}: {
  product: Product;
  texture?: string;
  /** The day of the stock count these numbers come from, when they aren't live. */
  counted?: string;
}) {
  const available = options(product, texture).reduce(
    (sum, v) => sum + Math.max(0, v.available),
    0,
  );
  return (
    <span className={available ? "stock" : "stock sold-out"}>
      {!available
        ? "Unavailable"
        : counted
          ? `${available} counted ${counted}`
          : `${available} available`}
    </span>
  );
}

export function ProductPrice({
  product,
  texture,
}: {
  product: Product;
  texture?: string;
}) {
  const variants = options(product, texture);
  const sellable = variants.filter((v) => v.available > 0);
  const priced = sellable.length ? sellable : variants;
  const first = priced[0];
  if (!first) return <>No priced options</>;
  if (priced.some((v) => v.currency !== first.currency))
    return <>See option prices</>;
  const lowest = priced.reduce((a, b) =>
    Number(a.price) <= Number(b.price) ? a : b,
  );
  return (
    <>
      {priced.some((v) => v.price !== lowest.price) && "From "}
      <RetailMoney amount={lowest.price} currency={lowest.currency} />
    </>
  );
}

export function ProductList({
  items,
  texture,
  search,
  counted,
}: {
  items: Product[];
  texture?: string;
  search?: string;
  counted?: string;
}) {
  if (!items.length)
    return (
      <Empty title="No matching products">
        Try another texture or <Link href="/shop">browse all products</Link>.
      </Empty>
    );
  return (
    <div className="product-grid">
      {items.map((item, index) => {
        const { product, href, exact } = catalogueCard(item, texture, search);
        const name = productTexture(product, texture);
        const choices = labelledOptions(options(product, texture)).map(
          ({
            id,
            sku,
            attributes,
            price,
            currency,
            available,
            label,
            short,
          }) => ({
            id,
            sku,
            attributes,
            price,
            currency,
            available,
            label,
            short,
          }),
        );
        const advertised = advertisedOption(choices);
        return (
          <article key={product.id} className="product-card">
            <Link
              className="product-link"
              href={href}
              prefetch={exact ? false : undefined}
            >
              <div className="product-frame">
                <Plate
                  eager={index < 4}
                  name={product.name}
                  media={mediaForTexture(product.media, name)[0]}
                  texture={name}
                  hair={isHairProduct(product)}
                />
              </div>
              <p className="card-category">
                {product.category.name}
                {name && (
                  <>
                    {" "}
                    <span aria-hidden="true">/</span> {name}
                  </>
                )}
              </p>
              <h3>{product.name}</h3>
              {exact && <p>SKU: {exact.sku}</p>}
              <div className="card-meta">
                <strong>
                  <ProductPrice product={product} texture={texture} />
                </strong>
                {/* With a choice of options, stock is shown for the option selected below, never as a total. */}
                {advertised && choices.length > 1 ? (
                  <span className="option-count">{optionCount(choices)}</span>
                ) : (
                  <ProductStock
                    product={product}
                    texture={texture}
                    counted={counted}
                  />
                )}
              </div>
              {demoProduct(product) && (
                <small className="sample-note">
                  Synthetic catalogue sample
                </small>
              )}
            </Link>
            {advertised && (
              <QuickAdd
                name={product.name}
                options={choices}
                initial={advertised.id}
                counted={counted}
              />
            )}
          </article>
        );
      })}
    </div>
  );
}

"use client";

import { useActionState, useState } from "react";
import { Empty, Field, Heading } from "@hair/ui";
import {
  describeOptions,
  isStudioIllustration,
  mediaForTexture,
} from "@hair/shared";
import Link from "next/link";
import type { RetailProduct } from "@hair/contracts";
import {
  AddButton,
  AddFeedback,
  useJustAdded,
} from "@/components/add-feedback";
import { Plate } from "@/components/product-plate";
import { isHairProduct } from "@/components/texture-studies";
import { RetailMoney } from "@/components/retail-money";
import { addToCart } from "@/lib/cart-actions";
import { bagQuantityLimit } from "@/lib/bag-quantity";
import { ShareSelection } from "./share-option";
import type { ShareOption } from "@/lib/variant-sharing";

export function ProductOptions({
  product,
  initial,
  sample,
  counted,
}: {
  product: Omit<RetailProduct, "variants"> & { variants: ShareOption[] };
  initial: { id?: string; notice: string };
  sample: boolean;
  /** The date of the stock count behind these numbers, when they aren't live. */
  counted?: string;
}) {
  const [choice, setChoice] = useState(initial);
  const [state, dispatch] = useActionState(addToCart, {});
  const added = useJustAdded(state, choice.id);
  const stock = (n: number) =>
    n < 1
      ? "Unavailable"
      : counted
        ? `${n} counted ${counted}`
        : `${n} available`;
  const selected = product.variants.find((v) => v.id === choice.id);
  const texture = selected?.attributes.Texture;
  // With no option chosen, the product's own photos still show; texture studies wait for a choice.
  const media = mediaForTexture(product.media, texture).filter(
    (m) => selected || !isStudioIllustration(m.url),
  );
  const hair = isHairProduct(product);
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
            media={media[0]}
            name={product.name}
            texture={texture}
            hair={hair}
          />
          {media.length > 1 && (
            <div className="thumbnails">
              {media.slice(1).map((m, i) => (
                <Plate
                  key={i}
                  name={product.name}
                  media={m}
                  texture={texture}
                  hair={hair}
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
            {sample && (
              <p className="detail-sample">
                Synthetic catalogue sample, not client stock.
              </p>
            )}
          </Heading>
          <section className="stack">
            <h2>Product options</h2>
            {counted && (
              <p className="detail-sample">
                Quantities are from the {counted} stock count, not live stock.
              </p>
            )}
            {choice.notice && (
              <p role="status" className="notice">
                {choice.notice}
              </p>
            )}
            {!product.variants.length ? (
              <Empty title="No options available">
                Please check the catalogue for another item.
              </Empty>
            ) : (
              // React resets a form after its action, which would check the option first rendered while the
              // selected option, its price and the button still describe the shopper's choice, so the next add
              // would be a different SKU. Cancelling the reset keeps the option and the quantity as chosen.
              <form
                action={dispatch}
                className="form"
                onReset={(e) => e.preventDefault()}
              >
                <fieldset>
                  <legend>Select an option</legend>
                  {product.variants.map((v) => (
                    <label key={v.id} className="option">
                      <input
                        type="radio"
                        name="variantId"
                        value={v.id}
                        checked={v.id === choice.id}
                        onChange={() => setChoice({ id: v.id, notice: "" })}
                        disabled={v.available < 1}
                        required
                      />
                      <span>
                        <strong>
                          {describeOptions(v.attributes) || "Standard option"}
                        </strong>
                        <small>
                          {v.sku} ·{" "}
                          <RetailMoney amount={v.price} currency={v.currency} />
                        </small>
                        <small>{stock(v.available)}</small>
                      </span>
                    </label>
                  ))}
                </fieldset>
                {selected && (
                  <div className="record" aria-live="polite">
                    <h3>Selected option</h3>
                    <p>
                      {describeOptions(selected.attributes) ||
                        "Standard option"}
                    </p>
                    <p>
                      <RetailMoney
                        amount={selected.price}
                        currency={selected.currency}
                      />{" "}
                      · {stock(selected.available)}
                    </p>
                    <p>
                      {selected.available > 0
                        ? "For pickup, confirm this option at your showroom. For delivery, confirm the fee and timing for your area."
                        : "This option cannot be added to your cart for pickup or delivery."}{" "}
                      <Link href="/guide#fulfilment">
                        Pickup &amp; delivery guidance
                      </Link>
                    </p>
                  </div>
                )}
                <Field label="Quantity to add">
                  <input
                    name="quantity"
                    type="number"
                    defaultValue={1}
                    min={1}
                    max={bagQuantityLimit}
                    required
                  />
                </Field>
                <AddButton
                  added={added}
                  disabled={!selected || selected.available < 1}
                />
                <AddFeedback state={state} current={choice.id} />
              </form>
            )}
            {selected && (
              <ShareSelection
                key={selected.id}
                name={product.name}
                slug={product.slug}
                option={selected}
              />
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

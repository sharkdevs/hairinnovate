"use client";
import { useState } from "react";
import { isStudioIllustration } from "@hair/shared";
import { Field, Money } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import { saveProduct } from "@/lib/catalogue-actions";
import type { Category, Product, Variant } from "@/lib/api";

type Row<T> = { key: number; value?: T };
export function ProductEditor({
  product,
  categories,
  prices,
}: {
  product?: Product;
  categories: Category[];
  prices: boolean;
}) {
  const [variants, setVariants] = useState<Row<Variant>[]>(
    product?.variants.length
      ? product.variants.map((value, key) => ({ value, key }))
      : [{ key: 0 }],
  );
  const [media, setMedia] = useState<Row<{ url: string; alt: string }>[]>(
    (product?.media ?? []).map((value, key) => ({ value, key })),
  );
  function next(rows: Row<unknown>[]) {
    return Math.max(-1, ...rows.map((r) => r.key)) + 1;
  }
  return (
    <ActionForm
      action={saveProduct.bind(null, product?.id ?? null)}
      className="form"
    >
      <section className="panel form">
        <h2>Product details</h2>
        <div className="two">
          <Field label="Product name">
            <input
              name="name"
              defaultValue={product?.name}
              maxLength={160}
              required
            />
          </Field>
          <Field label="URL slug">
            <input
              name="slug"
              defaultValue={product?.slug}
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              maxLength={100}
              required
            />
          </Field>
        </div>
        <Field label="Description">
          <textarea
            name="description"
            defaultValue={product?.description}
            maxLength={4000}
          />
        </Field>
        <Field label="Product category">
          <select
            name="categoryId"
            defaultValue={product?.category.id ?? ""}
            required
          >
            <option value="" disabled>
              Choose a category
            </option>
            {categories
              .filter((c) => !c.archived || c.id === product?.category.id)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        </Field>
        <label className="check">
          <input
            type="checkbox"
            name="published"
            defaultChecked={product?.published ?? false}
          />
          Published in the storefront
        </label>
      </section>
      <section className="panel stack">
        <h2>Variants and prices</h2>
        {variants.map(({ key, value }, i) => (
          <fieldset key={key} className="form">
            <legend>Option {i + 1}</legend>
            <input type="hidden" name="variantRow" value={key} />
            {value && (
              <input type="hidden" name={`id-${key}`} value={value.id} />
            )}
            <div className="three">
              <Field label="SKU">
                <input
                  name={`sku-${key}`}
                  defaultValue={value?.sku}
                  maxLength={100}
                  required
                />
              </Field>
              {prices ? (
                <>
                  <Field label="Retail price">
                    <input
                      type="number"
                      step=".01"
                      min="0"
                      name={`price-${key}`}
                      defaultValue={value?.price}
                      required
                    />
                  </Field>
                  <Field label="Currency">
                    <select
                      name={`currency-${key}`}
                      defaultValue={value?.currency ?? "KES"}
                    >
                      <option>KES</option>
                    </select>
                  </Field>
                </>
              ) : (
                value && (
                  <p>
                    Retail price:{" "}
                    <Money amount={value.price} currency={value.currency} />
                  </p>
                )
              )}
            </div>
            <Field label="Barcode (optional)">
              <input
                name={`barcode-${key}`}
                defaultValue={value?.barcode ?? ""}
                maxLength={100}
              />
            </Field>
            <label className="check">
              <input
                type="checkbox"
                name={`active-${key}`}
                defaultChecked={value?.active !== false}
              />
              Active option
            </label>
            <Field label="Attributes (one Name: value per line)">
              <textarea
                name={`attributes-${key}`}
                maxLength={2000}
                defaultValue={Object.entries(value?.attributes ?? {})
                  .map(([k, v]) => `${k}: ${v}`)
                  .join("\n")}
              />
            </Field>
            {!value && variants.length > 1 && (
              <button
                className="button secondary"
                type="button"
                onClick={() =>
                  setVariants((v) => v.filter((r) => r.key !== key))
                }
              >
                Remove option {i + 1}
              </button>
            )}
          </fieldset>
        ))}
        {prices && variants.length < 100 && (
          <div>
            <button
              className="button secondary"
              type="button"
              onClick={() => setVariants((v) => [...v, { key: next(v) }])}
            >
              Add a variant
            </button>
          </div>
        )}
      </section>
      <section className="panel stack">
        <h2>Product images</h2>
        <p className="muted">
          Use only images approved for the storefront. The first is the
          catalogue image.
        </p>
        {media.map(({ key, value }, i) => (
          <fieldset className="form" key={key}>
            <legend>Image {i + 1}</legend>
            <input type="hidden" name="mediaRow" value={key} />
            <Field
              label={
                isStudioIllustration(value?.url)
                  ? "Bundled studio illustration"
                  : "Image URL"
              }
            >
              <input
                name={`url-${key}`}
                type={isStudioIllustration(value?.url) ? "text" : "url"}
                readOnly={isStudioIllustration(value?.url)}
                defaultValue={value?.url}
                maxLength={2048}
                required
              />
            </Field>
            <Field label="Alternative text">
              <input
                name={`alt-${key}`}
                defaultValue={value?.alt}
                maxLength={160}
                required
              />
            </Field>
            <button
              type="button"
              className="button secondary"
              onClick={() => setMedia((v) => v.filter((r) => r.key !== key))}
            >
              Remove image {i + 1}
            </button>
          </fieldset>
        ))}
        {media.length < 15 && (
          <div>
            <button
              type="button"
              className="button secondary"
              onClick={() => setMedia((v) => [...v, { key: next(v) }])}
            >
              Add an image
            </button>
          </div>
        )}
      </section>
      <Submit>{product ? "Save product" : "Create product"}</Submit>
    </ActionForm>
  );
}

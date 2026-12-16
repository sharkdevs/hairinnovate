"use client";
import {
  useActionState,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { isMerchantPhoto, isStudioIllustration } from "@hair/shared";
import { Field, Money } from "@hair/ui";
import { Submit } from "@hair/ui/forms";
import { saveProduct } from "@/lib/catalogue-actions";
import type { Category, Product, Variant } from "@/lib/api";

type Row<T> = { key: number; value?: T };
const unchanging = () => () => {};
/**
 * False while the server's HTML is showing, true once React has hydrated the form. Hydration
 * rewrites a textarea's stored text, which discards an edit made before it, so those textareas
 * stay read-only until then.
 */
function useHydrated() {
  return useSyncExternalStore(
    unchanging,
    () => true,
    () => false,
  );
}
type Selection = {
  field: HTMLTextAreaElement;
  start: number;
  end: number;
  direction: "forward" | "backward" | "none";
};
/**
 * React also resets an untyped textarea's selection to the start whenever it rewrites the text:
 * on hydration and on each later commit of this form. Read the focused field's selection while
 * rendering and restore it before the next keystroke, so text selected while a field was still
 * read-only is replaced rather than pushed after the new text.
 */
function useKeptSelection() {
  const kept = useRef<Selection | null>(null);
  if (typeof document !== "undefined") {
    const field = document.activeElement;
    kept.current =
      field instanceof HTMLTextAreaElement &&
      (field.name === "description" || field.name.startsWith("attributes-"))
        ? {
            field,
            start: field.selectionStart,
            end: field.selectionEnd,
            direction: field.selectionDirection,
          }
        : null;
  }
  useLayoutEffect(() => {
    const was = kept.current;
    if (
      was &&
      document.activeElement === was.field &&
      (was.field.selectionStart !== was.start ||
        was.field.selectionEnd !== was.end)
    )
      was.field.setSelectionRange(was.start, was.end, was.direction);
  });
}
export function ProductEditor({
  product,
  categories,
  prices,
}: {
  product?: Product;
  categories: Category[];
  prices: boolean;
}) {
  const [issue, submit, pending] = useActionState(
    saveProduct.bind(null, product?.id ?? null),
    null,
  );
  const notice = useRef<HTMLParagraphElement>(null);
  const errorId = useId();
  const hydrated = useHydrated();
  useKeptSelection();
  useEffect(() => {
    if (issue) notice.current?.focus();
  }, [issue]);
  function error(field?: string) {
    if (!issue || issue.field !== field) return null;
    return (
      <p
        id={errorId}
        ref={notice}
        role="alert"
        tabIndex={-1}
        className="notice error"
      >
        {issue.error}
      </p>
    );
  }
  function control(name: string) {
    return {
      name,
      "aria-invalid": issue?.field === name || undefined,
      "aria-describedby": issue?.field === name ? errorId : undefined,
    };
  }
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
    <form
      action={submit}
      // React resets uncontrolled fields even when a resolved action reports an error.
      onReset={(event) => event.preventDefault()}
      className="form"
    >
      {error()}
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
        {error("description")}
        <Field label="Description">
          <textarea
            {...control("description")}
            defaultValue={product?.description}
            maxLength={4000}
            readOnly={!hydrated}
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
              <div className="field">
                {error(`sku-${key}`)}
                <Field label="SKU">
                  <input
                    {...control(`sku-${key}`)}
                    defaultValue={value?.sku}
                    maxLength={100}
                    required
                  />
                </Field>
              </div>
              {prices ? (
                <>
                  <div className="field">
                    {error(`price-${key}`)}
                    <Field label="Retail price">
                      <input
                        type="number"
                        step=".01"
                        min="0"
                        {...control(`price-${key}`)}
                        defaultValue={value?.price}
                        required
                      />
                    </Field>
                  </div>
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
            {error(`attributes-${key}`)}
            <Field label="Attributes (one Name: value per line)">
              <textarea
                {...control(`attributes-${key}`)}
                maxLength={2000}
                readOnly={!hydrated}
                defaultValue={Object.entries(value?.attributes ?? {})
                  .map(([k, v]) => `${k}: ${v}`)
                  .join("\n")}
              />
            </Field>
            {!value && variants.length > 1 && (
              <button
                className="button secondary"
                type="button"
                disabled={pending}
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
              disabled={pending}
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
        {media.map(({ key, value }, i) => {
          // Bundled and imported preview paths are kept as stored; new images are HTTPS addresses.
          const kept = isStudioIllustration(value?.url)
            ? "Bundled studio illustration"
            : isMerchantPhoto(value?.url)
              ? "Imported catalogue photo"
              : null;
          return (
            <fieldset className="form" key={key}>
              <legend>Image {i + 1}</legend>
              <input type="hidden" name="mediaRow" value={key} />
              {error(`url-${key}`)}
              <Field label={kept ?? "Image URL"}>
                <input
                  {...control(`url-${key}`)}
                  type={kept ? "text" : "url"}
                  readOnly={!!kept}
                  defaultValue={value?.url}
                  maxLength={2048}
                  required
                />
              </Field>
              {error(`alt-${key}`)}
              <Field label="Alternative text">
                <input
                  {...control(`alt-${key}`)}
                  defaultValue={value?.alt}
                  maxLength={160}
                  required
                />
              </Field>
              <button
                type="button"
                className="button secondary"
                disabled={pending}
                onClick={() => setMedia((v) => v.filter((r) => r.key !== key))}
              >
                Remove image {i + 1}
              </button>
            </fieldset>
          );
        })}
        {media.length < 15 && (
          <div>
            <button
              type="button"
              className="button secondary"
              disabled={pending}
              onClick={() => setMedia((v) => [...v, { key: next(v) }])}
            >
              Add an image
            </button>
          </div>
        )}
      </section>
      <Submit>{product ? "Save product" : "Create product"}</Submit>
    </form>
  );
}

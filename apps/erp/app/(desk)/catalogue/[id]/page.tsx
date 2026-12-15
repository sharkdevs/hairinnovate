import Link from "next/link";
import { Heading, Money } from "@hair/ui";
import { ActionForm, Submit } from "@hair/ui/forms";
import {
  call,
  has,
  requirePerm,
  seg,
  type Product,
  type Category,
  type List,
} from "@/lib/api";
import { archiveProduct } from "@/lib/catalogue-actions";
import { ProductEditor } from "@/components/product-editor";
export default async function ProductPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const user = await requirePerm("catalogue.read"),
    { id } = await params;
  const product = await call<Product>(`admin/products/${seg(id)}`);
  const edit = has(user, "catalogue.manage") && !product.archived;
  const cats = edit ? await call<List<Category>>("admin/categories") : null;
  return (
    <>
      <Heading eyebrow="Catalogue / Product" title={product.name}>
        {product.archived
          ? "Archived"
          : product.published
            ? "Published"
            : "Draft"}{" "}
        · {product.category.name}
      </Heading>
      {cats ? (
        <div className="stack">
          {product.slug.startsWith("review-") && (
            <p className="notice">
              Before publishing, confirm the name and category, replace the
              review slug and draft description, and use only approved images,
              SKUs and prices. Stock is recorded separately.
            </p>
          )}
          <p className="muted">
            To publish, keep at least one option active and set a positive KES
            price for every active option.
          </p>
          <ProductEditor
            product={product}
            categories={cats.items}
            prices={has(user, "prices.edit")}
          />
          <details className="panel">
            <summary>Archive product</summary>
            <ActionForm action={archiveProduct.bind(null, id)}>
              <p>Archiving removes this product from the customer catalogue.</p>
              <label className="check">
                <input type="checkbox" name="confirm" required />I confirm this
                product should be archived.
              </label>
              <Submit secondary>Confirm archive</Submit>
            </ActionForm>
          </details>
        </div>
      ) : (
        <div className="panel stack">
          <p>{product.description}</p>
          <h2>Variants</h2>
          {product.variants.map((v) => (
            <p key={v.id}>
              {v.sku} · <Money amount={v.price} currency={v.currency} /> ·{" "}
              {v.available} available
            </p>
          ))}
          <Link href="/catalogue">Back to catalogue</Link>
        </div>
      )}
    </>
  );
}

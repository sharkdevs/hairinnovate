import Link from "next/link";
import { Empty, Money } from "@hair/ui";
import { ProductStatus } from "@/components/merchandise";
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
    <div className="merch">
      <div className="merch-tools">
        <Link href="/catalogue">Back to catalogue</Link>
        <span className="muted">/ {product.category.name}</span>
      </div>
      <header className="merch-title">
        <h1>{product.name}</h1>
        <ProductStatus product={product} />
      </header>
      {cats ? (
        <>
          {product.slug.startsWith("review-") && (
            <p className="notice">
              Before publishing, confirm the name and category, replace the
              review slug and draft description, and use only approved images,
              SKUs and prices. Stock is recorded separately.
            </p>
          )}
          <ProductEditor
            product={product}
            categories={cats.items}
            prices={has(user, "prices.edit")}
          />
          <details className="merch-archive">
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
        </>
      ) : (
        <section className="merch-section">
          {product.description && <p>{product.description}</p>}
          <h2>Variants</h2>
          {product.variants.length ? (
            <div
              className="scroll-table"
              tabIndex={0}
              role="region"
              aria-label="Product variants"
            >
              <table>
                <thead>
                  <tr>
                    <th>SKU</th>
                    <th>Status</th>
                    <th className="merch-number">Retail</th>
                    <th className="merch-number">Available</th>
                  </tr>
                </thead>
                <tbody>
                  {product.variants.map((v) => (
                    <tr key={v.id}>
                      <td>{v.sku}</td>
                      <td>
                        <span className="merch-status">
                          {v.active === false ? "Inactive" : "Active"}
                        </span>
                      </td>
                      <td className="merch-number">
                        <Money amount={v.price} currency={v.currency} />
                      </td>
                      <td className="merch-number">{v.available}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty title="No variants">
              No SKUs have been added to this product.
            </Empty>
          )}
        </section>
      )}
    </div>
  );
}

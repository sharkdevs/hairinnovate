import Link from "next/link";
import { Empty } from "@hair/ui";
import { call, requirePerm, type List, type Category } from "@/lib/api";
import { ProductEditor } from "@/components/product-editor";
export default async function NewProduct() {
  await requirePerm("catalogue.manage");
  await requirePerm("prices.edit");
  const categories = await call<List<Category>>("admin/categories");
  return (
    <div className="merch">
      <div className="merch-tools">
        <Link href="/catalogue">Back to catalogue</Link>
      </div>
      <header className="merch-title">
        <h1>New product</h1>
      </header>
      {categories.items.length ? (
        <ProductEditor categories={categories.items} prices />
      ) : (
        <Empty title="A category is needed first">
          <Link href="/catalogue/categories">Create a category</Link> before
          adding a product.
        </Empty>
      )}
    </div>
  );
}

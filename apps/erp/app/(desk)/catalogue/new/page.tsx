import Link from "next/link";
import { Empty, Heading } from "@hair/ui";
import { call, requirePerm, type List, type Category } from "@/lib/api";
import { ProductEditor } from "@/components/product-editor";
export default async function NewProduct() {
  await requirePerm("catalogue.manage");
  await requirePerm("prices.edit");
  const categories = await call<List<Category>>("admin/categories");
  return (
    <>
      <Heading eyebrow="Catalogue / Create" title="New product">
        Add the product details, sellable options and publication settings.
      </Heading>
      {categories.items.length ? (
        <ProductEditor categories={categories.items} prices />
      ) : (
        <Empty title="A category is needed first">
          <Link href="/catalogue/categories">Create a category</Link> before
          adding a product.
        </Empty>
      )}
    </>
  );
}

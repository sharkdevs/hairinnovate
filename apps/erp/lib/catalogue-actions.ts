"use server";
import { redirect } from "next/navigation";
import { readProductRows, type ProductIssue } from "./catalogue-rows";
import type { Result } from "@hair/ui/forms";
import { call, has, issue, requirePerm, seg, StaffError, text } from "./api";

export async function saveCategory(
  id: string | null,
  _: Result,
  f: FormData,
): Promise<Result> {
  await requirePerm("catalogue.manage");
  const name = text(f, "name", 120),
    slug = text(f, "slug", 120);
  if (!name || !slug) return { error: "Provide a category name and URL slug." };
  try {
    await call(
      `admin/categories${id ? `/${seg(id)}` : ""}`,
      id ? "PATCH" : "POST",
      { name, slug, ...(id ? { archived: f.has("archived") } : {}) },
    );
  } catch (e) {
    return { error: issue(e) };
  }
  redirect("/catalogue/categories");
}
export async function saveProduct(
  id: string | null,
  _: ProductIssue | null,
  f: FormData,
): Promise<ProductIssue> {
  const u = await requirePerm("catalogue.manage"),
    prices = has(u, "prices.edit");
  if (!id && !prices)
    return {
      error: "Creating a priced variant requires price-editing permission.",
    };
  const name = text(f, "name", 160),
    slug = text(f, "slug", 160),
    description = text(f, "description", 4000),
    categoryId = text(f, "categoryId", 100);
  if (!name || !slug || !categoryId)
    return { error: "Product name, slug and category are required." };
  if (
    f.has("published") &&
    description.toLowerCase().includes("unverified research draft")
  )
    return {
      error: "Replace the research draft description before publishing.",
      field: "description",
    };
  const rows = readProductRows(f, prices);
  if ("error" in rows) return rows;
  try {
    await call(
      `admin/products${id ? `/${seg(id)}` : ""}`,
      id ? "PATCH" : "POST",
      {
        name,
        slug,
        description,
        categoryId,
        published: f.has("published"),
        ...rows,
      },
    );
  } catch (e) {
    if (e instanceof StaffError && e.status === 409)
      return {
        error:
          "Save conflict. Check that the URL slug, SKUs and barcodes are unique and the product has not changed.",
      };
    return { error: issue(e) };
  }
  redirect("/catalogue");
}
export async function archiveProduct(
  id: string,
  _: Result,
  f: FormData,
): Promise<Result> {
  await requirePerm("catalogue.manage");
  if (!f.has("confirm"))
    return { error: "Confirm the archive before continuing." };
  try {
    await call(`admin/products/${seg(id)}`, "DELETE");
  } catch (e) {
    return { error: issue(e) };
  }
  redirect("/catalogue");
}

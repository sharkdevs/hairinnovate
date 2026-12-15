"use server";
import { redirect } from "next/navigation";
import { isCatalogueImage } from "@hair/shared";
import type { Result } from "@hair/ui/forms";
import { call, has, issue, requirePerm, seg, text } from "./api";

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
  _: Result,
  f: FormData,
): Promise<Result> {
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
    };
  const variants = [],
    media = [];
  const rows = f.getAll("variantRow"),
    pictures = f.getAll("mediaRow");
  if (rows.length < 1 || rows.length > 100 || pictures.length > 15)
    return { error: "Include 1–100 variants and at most 15 images." };
  for (const row of rows) {
    if (typeof row !== "string" || !/^\d+$/.test(row))
      return { error: "Invalid option." };
    const sku = text(f, `sku-${row}`, 100),
      variantId = text(f, `id-${row}`, 100);
    if (!sku || (!variantId && !prices))
      return {
        error:
          "Every option needs a SKU. New options require price-editing permission.",
      };
    const lines = text(f, `attributes-${row}`, 2000)
      .split(/\r?\n/)
      .map((x) => x.trim())
      .filter(Boolean);
    const pairs = lines.map((line) => {
      const sep = line.indexOf(":");
      return sep > 0
        ? [line.slice(0, sep).trim(), line.slice(sep + 1).trim()]
        : ["", ""];
    });
    if (
      pairs.length > 24 ||
      pairs.some(([k, v]) => !k || !v || k.length > 60 || v.length > 100) ||
      new Set(pairs.map(([k]) => k)).size !== pairs.length
    )
      return {
        error:
          "Use up to 24 unique attributes in the form Name: value (60/100 characters).",
      };
    const price = text(f, `price-${row}`, 20),
      currency = text(f, `currency-${row}`, 3);
    if (
      prices &&
      (!/^\d+(\.\d{1,2})?$/.test(price) || !/^[A-Z]{3}$/.test(currency))
    )
      return {
        error:
          "Each variant needs a non-negative decimal price and a three-letter currency.",
      };
    if (
      prices &&
      f.has("published") &&
      f.has(`active-${row}`) &&
      Number(price) <= 0
    )
      return {
        error: "Set a positive price for each active option before publishing.",
      };
    variants.push({
      ...(variantId ? { id: variantId } : {}),
      sku,
      attributes: Object.fromEntries(pairs),
      active: f.has(`active-${row}`),
      barcode: text(f, `barcode-${row}`, 100) || null,
      ...(prices ? { price, currency } : {}),
    });
  }
  for (const row of pictures) {
    const url = text(f, `url-${row}`, 2048),
      alt = text(f, `alt-${row}`, 250);
    if (!url && !alt) continue;
    if (!isCatalogueImage(url) || !alt) {
      return {
        error:
          "Use an HTTPS image or a bundled studio illustration, with descriptive alternative text.",
      };
    }
    media.push({ url, alt });
  }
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
        variants,
        media,
      },
    );
  } catch (e) {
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

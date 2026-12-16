import { isCatalogueImage } from "@hair/shared";

export type ProductIssue = { error: string; field?: string };

function problem(error: string, field?: string): ProductIssue {
  return { error, field };
}

export function readProductRows(f: FormData, prices: boolean) {
  const text = (key: string) => {
    const value = f.get(key);
    return typeof value === "string" ? value.trim() : "";
  };
  const variants = [],
    media = [];
  const rows = f.getAll("variantRow"),
    pictures = f.getAll("mediaRow");
  if (rows.length < 1 || rows.length > 100 || pictures.length > 15)
    return problem("Include 1–100 variants and at most 15 images.");
  for (const [index, row] of rows.entries()) {
    if (typeof row !== "string" || !/^\d+$/.test(row))
      return problem(
        "Invalid option. Reload the product and check its options.",
      );
    const label = `Option ${index + 1}`;
    const sku = text(`sku-${row}`),
      variantId = text(`id-${row}`);
    if (!variantId && !prices)
      return problem(
        `${label}: Adding an option requires price-editing permission.`,
      );
    if (!sku || sku.length > 100)
      return problem(
        `${label}: Enter a SKU of up to 100 characters.`,
        `sku-${row}`,
      );
    const raw = text(`attributes-${row}`);
    const pairs = raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line): [string, string] => {
        const sep = line.indexOf(":");
        return sep > 0
          ? [line.slice(0, sep).trim(), line.slice(sep + 1).trim()]
          : ["", ""];
      });
    if (
      raw.length > 2000 ||
      pairs.length > 24 ||
      pairs.some(([k, v]) => !k || !v || k.length > 60 || v.length > 100) ||
      new Set(pairs.map(([k]) => k)).size !== pairs.length
    )
      return problem(
        `${label}: Enter one Name: value per line. Use up to 24 unique names (60 characters each) and values up to 100 characters.`,
        `attributes-${row}`,
      );
    const price = text(`price-${row}`),
      currency = text(`currency-${row}`);
    const active = f.has(`active-${row}`);
    if (
      prices &&
      (!/^(0|[1-9]\d{0,11})(\.\d{1,2})?$/.test(price) || currency !== "KES")
    )
      return problem(
        `${label}: Enter a non-negative KES price with up to two decimal places.`,
        `price-${row}`,
      );
    if (prices && f.has("published") && active && Number(price) <= 0)
      return problem(
        `${label}: Set a positive price or make this option inactive before publishing.`,
        `price-${row}`,
      );
    variants.push({
      ...(variantId ? { id: variantId } : {}),
      sku,
      attributes: Object.fromEntries(pairs),
      active,
      barcode: text(`barcode-${row}`) || null,
      ...(prices ? { price, currency } : {}),
    });
  }
  if (f.has("published") && !variants.some((v) => v.active))
    return problem(
      "Activate at least one priced option before publishing, or save as a draft.",
    );
  for (const [index, row] of pictures.entries()) {
    if (typeof row !== "string" || !/^\d+$/.test(row))
      return problem("Invalid image row. Remove it and add the image again.");
    const url = text(`url-${row}`),
      alt = text(`alt-${row}`);
    if (!isCatalogueImage(url))
      return problem(
        `Image ${index + 1}: Use an approved HTTPS image URL without account details, or remove the image.`,
        `url-${row}`,
      );
    if (!alt || alt.length > 160)
      return problem(
        `Image ${index + 1}: Enter descriptive alternative text of up to 160 characters.`,
        `alt-${row}`,
      );
    media.push({ url, alt });
  }
  return { variants, media };
}

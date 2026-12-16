import { createHash } from "node:crypto";
import { z } from "zod";
import { money, slug, variantAttributes } from "../packages/validation";
import { fingerprint } from "../apps/api/src/commerce/rules";

const label = z.string().trim().min(1).max(160);
const row = z.int().min(1).max(1048576);
const item = z.strictObject({
  row,
  sku: z.string().regex(/^HI-[A-F0-9]{12}$/),
  priceKes: money.refine((price) => !/^0(?:\.0{1,2})?$/.test(price)),
  quantity: z.int().min(0).max(2147483647),
  attributes: variantAttributes,
});
const batch = z.strictObject({
  batchId: z.uuid().lowercase(),
  sourceSha256: z.string().regex(/^[a-f0-9]{64}$/),
  snapshotDate: z.iso.date(),
  products: z
    .array(
      z.strictObject({
        startRow: row,
        disposition: z.enum(["draft", "publish"]),
        name: label,
        slug: slug.refine((value) => !value.startsWith("review-")),
        description: z
          .string()
          .trim()
          .min(1)
          .max(4000)
          .refine((s) => !/unverified research draft/i.test(s)),
        category: z.strictObject({ name: label.max(120), slug }),
        variants: z.array(item).min(1).max(100),
      }),
    )
    .min(1)
    .max(500),
});
const photos = z
  .array(
    z.strictObject({
      startRow: row,
      url: z.string().regex(/^\/photos\/merchant\/[a-f0-9]{64}\.webp$/),
      alt: label,
    }),
  )
  .max(7500);

export function localTarget(env: NodeJS.ProcessEnv) {
  const uri = env.DATABASE_URL;
  const db = uri && URL.canParse(uri) ? new URL(uri) : null;
  if (
    !uri ||
    !db ||
    env.APP_ENV !== "local" ||
    env.NODE_ENV === "production" ||
    !["postgresql:", "postgres:"].includes(db.protocol) ||
    !["localhost", "127.0.0.1", "[::1]"].includes(db.hostname) ||
    db.pathname !== "/hair_merchant" ||
    db.search ||
    db.hash
  )
    throw new Error("Use the dedicated loopback preview database only.");
  return uri;
}

export function internalSku(batchId: string, row: number) {
  const id = createHash("sha256").update(`${batchId}:${row}`).digest("hex");
  return `HI-${id.slice(0, 12).toUpperCase()}`;
}

export function requireEncoding(encoding: string, text: string) {
  if (encoding === "UTF8") return;
  if (
    encoding !== "WIN1252" ||
    /[^\p{ASCII}\u00a0-\u00ff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/u.test(text)
  )
    throw new Error(
      "Review labels for database encoding; no substitutions are made.",
    );
}

function distinct(values: string[]) {
  if (new Set(values).size !== values.length)
    throw new Error("Duplicate catalogue identity.");
}

export function cataloguePlan(
  input: unknown,
  manifest: unknown,
  locationCode: string,
) {
  const data = batch.parse(input);
  const images = photos.parse(manifest);
  const serialized = JSON.stringify([data, images]);
  if (
    !locationCode ||
    /\uFFFD|\\u(?:0000|d[89a-f][\da-f]{2})/i.test(serialized)
  )
    throw new Error("Invalid location or damaged text.");
  distinct(data.products.map((p) => p.slug));
  distinct(data.products.map((p) => p.name.toLowerCase()));
  distinct(data.products.flatMap((p) => p.variants.map((v) => v.sku)));
  distinct(images.map((m) => m.url));
  const categories = new Map<string, string>();
  const starts = new Set(data.products.map((p) => p.startRow));
  if (images.some((m) => !starts.has(m.startRow)))
    throw new Error("No product for image group.");
  let previous = 0;
  const products = data.products.map((p) => {
    if (
      categories.has(p.category.slug) &&
      categories.get(p.category.slug) !== p.category.name
    )
      throw new Error("Conflicting category labels.");
    categories.set(p.category.slug, p.category.name);
    const grouped = new Map<string, Set<string>>();
    if (previous >= p.startRow) throw new Error("Overlapping product groups.");
    for (const [index, v] of p.variants.entries()) {
      if (
        v.row !== p.startRow + index ||
        v.sku !== internalSku(data.batchId, v.row)
      )
        throw new Error("Invalid row or internal SKU.");
      previous = v.row;
      for (const [key, value] of Object.entries(v.attributes)) {
        const options = grouped.get(key) ?? new Set<string>();
        options.add(value);
        grouped.set(key, options);
      }
    }
    const attributes = Array.from(grouped, ([name, values]) => ({
      name,
      values: [...values].sort(),
    }));
    const media = images
      .filter((m) => m.startRow === p.startRow)
      .map(({ url, alt }) => ({ url, alt }));
    if (media.length > 15) throw new Error("Too many product images.");
    return { ...p, attributes, media };
  });
  distinct([...categories.values()].map((name) => name.toLowerCase()));
  const ready = products.every(
    (p) => p.disposition === "draft" || p.media.length > 0,
  );
  return {
    ...data,
    products,
    locationCode,
    ready,
    digest: fingerprint({ data, images, locationCode }),
  };
}

export type CataloguePlan = ReturnType<typeof cataloguePlan>;
export function checkReplay(
  plan: CataloguePlan,
  receipt: { id: string; key: string; response: unknown } | null,
) {
  if (!receipt) return false;
  const prior = z.object({ digest: z.string() }).safeParse(receipt.response);
  if (
    receipt.id !== plan.batchId ||
    receipt.key !== plan.sourceSha256 ||
    !prior.success ||
    prior.data.digest !== plan.digest
  )
    throw new Error(
      "Conflicting import receipt. Existing records were not changed.",
    );
  return true;
}

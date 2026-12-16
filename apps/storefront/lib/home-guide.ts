import type { RetailProduct } from "@hair/contracts";
import {
  isCatalogueImage,
  isStudioIllustration,
  optionHref,
} from "@hair/shared";
import { withRevision } from "@hair/shared/option-revision";
import { inches } from "./hair-length";

export { inches };

/** The catalogue's own wave texture for the wave campaign: an exact "Wave", else the first named wave. */
export function waveTexture(items: readonly { name: string }[]) {
  const names = items.map((t) => t.name.trim()).filter(Boolean);
  return (
    names.find((name) => name.toLowerCase() === "wave") ??
    names
      .filter((name) => /\bwave\b/i.test(name))
      .sort((a, b) => a.localeCompare(b))[0]
  );
}

export type LengthOption = {
  href: string;
  name: string;
  detail: string;
  price: string;
  currency: string;
  available: number;
};
export type LengthGroup = {
  inches: number;
  label: string;
  options: LengthOption[];
};

/**
 * Available options grouped by length, shortest first, with at most `perLength` products each.
 * Each product shows its lowest-priced option at that length, naming the colour when shades share
 * the length. Every link opens that exact option, so the price and stock shown are the ones a
 * shopper gets.
 */
export function lengthGroups(
  products: readonly RetailProduct[],
  perLength = 4,
): LengthGroup[] {
  const groups = new Map<number, LengthGroup>();
  for (const product of products) {
    const byLength = new Map<number, RetailProduct["variants"]>();
    for (const variant of product.variants) {
      const n = inches(variant.attributes.Length);
      if (n === undefined || variant.available <= 0) continue;
      byLength.set(n, [...(byLength.get(n) ?? []), variant]);
    }
    for (const [n, variants] of byLength) {
      const group = groups.get(n) ?? {
        inches: n,
        label: `${n} in`,
        options: [],
      };
      groups.set(n, group);
      if (group.options.length >= perLength) continue;
      const variant = variants.reduce((a, b) =>
        Number(b.price) < Number(a.price) ? b : a,
      );
      const shades = new Set(variants.map((v) => v.attributes.Colour)).size > 1;
      group.options.push({
        href: optionHref(product.slug, withRevision(product.name, variant)),
        name: product.name,
        detail: [
          variant.attributes.Texture,
          shades && variant.attributes.Colour
            ? `Colour ${variant.attributes.Colour}`
            : undefined,
          product.category.name,
        ]
          .filter(Boolean)
          .join(" · "),
        price: variant.price,
        currency: variant.currency,
        available: variant.available,
      });
    }
  }
  return [...groups.values()].sort((a, b) => a.inches - b.inches);
}

/**
 * The unfiltered home shelf: in-stock products taken in turn from each range, largest range first,
 * preferring a texture not already shown, so the opening leads aren't four neighbours in name order.
 * Only display order changes; when too few are in stock the rest follow in the API's order.
 */
export function shelfLeads(items: readonly RetailProduct[], count = 4) {
  const texture = (p: RetailProduct) =>
    p.variants.find((v) => v.attributes.Texture)?.attributes.Texture;
  const inStock = items.filter((p) => p.variants.some((v) => v.available > 0));
  const lanes = new Map<string, RetailProduct[]>();
  for (const p of inStock)
    lanes.set(p.category.slug, [...(lanes.get(p.category.slug) ?? []), p]);
  const order = [...lanes.values()].sort((a, b) => b.length - a.length);
  const picked: RetailProduct[] = [];
  const shown = new Set<string | undefined>();
  while (picked.length < count && order.some((lane) => lane.length))
    for (const lane of order) {
      if (!lane.length || picked.length >= count) continue;
      const i = Math.max(
        0,
        lane.findIndex((p) => !shown.has(texture(p))),
      );
      const [next] = lane.splice(i, 1);
      picked.push(next!);
      shown.add(texture(next!));
    }
  for (const p of items)
    if (picked.length < count && !picked.includes(p)) picked.push(p);
  return picked;
}
/** Where a length usually falls on straight hair; curls and waves sit shorter. */
export function typicalFall(n: number) {
  if (n <= 9) return "around the chin";
  if (n <= 11) return "between the chin and the shoulders";
  if (n <= 13) return "around the shoulders";
  if (n <= 15) return "just past the shoulders";
  if (n <= 17) return "around the collarbone";
  if (n <= 19) return "around the chest";
  if (n <= 22) return "below the chest";
  if (n <= 26) return "around the middle of the back";
  return "towards the waist";
}

/**
 * Each texture's first catalogue photo, from an in-stock product when there is one, keyed by
 * lower-case texture name. Studio samples are not photos of a product and never count.
 */
export function textureCovers(items: readonly RetailProduct[]) {
  const covers = new Map<string, { url: string; stocked: boolean }>();
  for (const product of items) {
    const url = product.media.find(
      (m) => isCatalogueImage(m.url) && !isStudioIllustration(m.url),
    )?.url;
    if (!url) continue;
    for (const v of product.variants) {
      const texture = v.attributes.Texture?.trim().toLowerCase();
      if (!texture) continue;
      const stocked = v.available > 0;
      const seen = covers.get(texture);
      if (!seen || (stocked && !seen.stocked))
        covers.set(texture, { url, stocked });
    }
  }
  return Object.fromEntries([...covers].map(([name, { url }]) => [name, url]));
}

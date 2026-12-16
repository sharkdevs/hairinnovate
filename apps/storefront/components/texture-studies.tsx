import type { RetailProduct as Product } from "@hair/contracts";

const studies = [
  { name: "Curly", key: "curly" },
  { name: "Straight", key: "straight" },
  { name: "Wave", key: "wave" },
  { name: "Yaki", key: "yaki" },
] as const;

export function studyFor(texture?: string) {
  return (
    studies.find(
      (study) => study.name.toLowerCase() === texture?.toLowerCase(),
    ) ?? { name: texture || "Studio", key: "studio" }
  );
}
export type TextureIndex = { items: { name: string }[] };

// Studio portraits that also suit a related catalogue texture.
const portraitAliases: Record<string, string> = {
  "body wave": "wave",
  "kinky straight": "yaki",
};
// Used only when the catalogue has no photo of that texture.
const nearestPortrait: Record<string, string> = { "deep wave": "wave" };
/** The shortcut picture for a texture: its studio portrait, else the catalogue's own photo, else the nearest portrait. */
export function textureCover(name: string, catalogue?: string) {
  const key = name.trim().toLowerCase();
  const own =
    studies.find((s) => s.name.toLowerCase() === key)?.key ??
    portraitAliases[key];
  if (own) return `/photos/textures/${own}.webp`;
  if (catalogue) return catalogue;
  const near = nearestPortrait[key];
  return near ? `/photos/textures/${near}.webp` : undefined;
}

// Catalogue ranges that are hair whatever their option labels say; anything else may be a tool.
const hairRanges = new Set([
  "wigs",
  "bundles",
  "closures",
  "frontals",
  "closures-and-frontals",
  "crochet-hair",
]);
/** Whether a stand-in hair photo suits this product when it has no photo of its own. */
export function isHairProduct(product: Pick<Product, "category" | "variants">) {
  return (
    hairRanges.has(product.category.slug) ||
    product.variants.some((v) => v.attributes?.Texture)
  );
}

export function productTexture(product: Product, selected = "") {
  const textures = product.variants
    .map((v) => v.attributes?.Texture)
    .filter(Boolean);
  return (
    textures.find((name) => name?.toLowerCase() === selected.toLowerCase()) ??
    textures[0]
  );
}
export function sortedTextures(items: TextureIndex["items"]) {
  return [...items].sort((a, b) => {
    const rank = (name: string) => {
      const i = studies.findIndex(
        (s) => s.name.toLowerCase() === name.toLowerCase(),
      );
      return i < 0 ? studies.length : i;
    };
    return rank(a.name) - rank(b.name) || a.name.localeCompare(b.name);
  });
}

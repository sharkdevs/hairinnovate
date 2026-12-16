import type { Product } from "@/lib/api";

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

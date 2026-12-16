import { isCatalogueImage, mediaForTexture } from "@hair/shared";
import { lineSelection, variantAttributes } from "@hair/validation";
import type { ProductSelection } from "@hair/contracts";

type Media = NonNullable<ProductSelection["thumbnail"]>;

export function catalogueSelection(
  product: { name: string; media: Media[] },
  rawAttributes: unknown,
) {
  const attributes = variantAttributes.safeParse(rawAttributes).data ?? {};
  return {
    name: product.name,
    attributes,
    thumbnail: mediaForTexture(product.media, attributes.Texture)[0] ?? null,
  } satisfies ProductSelection;
}

export function purchasedSelection(value: unknown): ProductSelection | null {
  const saved = lineSelection.safeParse(value);
  if (!saved.success) return null;
  const { name, attributes, thumbnail } = saved.data;
  return {
    name,
    attributes,
    thumbnail: thumbnail && isCatalogueImage(thumbnail.url) ? thumbnail : null,
  };
}

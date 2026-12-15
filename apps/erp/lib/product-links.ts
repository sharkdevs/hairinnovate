import type { RetailProduct } from "@hair/contracts";
import { describeOptions, optionHref } from "@hair/shared";
import { withRevision } from "@hair/shared/option-revision";

export function availableLinks(products: RetailProduct[], origin: string) {
  return products.flatMap(({ name, slug, variants }) =>
    variants
      .filter((option) => option.available > 0)
      .map((option) => ({
        name,
        sku: option.sku,
        description: describeOptions(option.attributes),
        price: option.price,
        currency: option.currency,
        link: optionHref(slug, withRevision(name, option), origin),
      })),
  );
}

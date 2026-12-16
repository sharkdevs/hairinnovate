import type { RetailVariant } from "@hair/contracts";
import { describeOptions, optionHref } from "@hair/shared";

export type ShareOption = RetailVariant & { revision: string };
export type SelectionQuery = {
  variant?: string | string[];
  v?: string | string[];
  texture?: string | string[];
};

export function initialChoice(options: ShareOption[], query: SelectionQuery) {
  if (query.variant !== undefined || query.v !== undefined) {
    const option = options.find((v) => v.id === query.variant);
    if (!option)
      return {
        id: undefined,
        notice:
          "The shared option is no longer available. Review the current options below.",
      };
    if (query.v !== undefined && query.v !== option.revision)
      return {
        id: undefined,
        notice:
          "The shared option has changed. Check its current details and choose an option to continue.",
      };
    return {
      id: option.id,
      notice:
        option.available > 0
          ? ""
          : "The shared option is currently unavailable.",
    };
  }
  const texture =
    typeof query.texture === "string" ? query.texture.toLowerCase() : "";
  // Without an explicit choice, start on the price the card advertised: the lowest-priced
  // available option for the active texture, the first in display order on a tie.
  const match = options
    .filter(
      (v) =>
        v.available > 0 &&
        (!texture || texture === v.attributes.Texture?.toLowerCase()),
    )
    .reduce<ShareOption | undefined>(
      (best, v) => (!best || Number(v.price) < Number(best.price) ? v : best),
      undefined,
    );
  return {
    id: match?.id,
    notice:
      !match && texture ? "No available option matches that texture." : "",
  };
}

export function shareText(
  origin: string,
  slug: string,
  name: string,
  option: ShareOption,
) {
  const link = optionHref(slug, option, origin);
  const description = describeOptions(option.attributes);
  return {
    link,
    enquiry: `Is this ${name} option available for pickup or delivery?\n${[description, `SKU: ${option.sku}`].filter(Boolean).join(" · ")}\n${link}`,
  };
}

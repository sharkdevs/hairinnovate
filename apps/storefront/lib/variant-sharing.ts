import type { RetailVariant } from "@hair/contracts";
import { describeOptions } from "@hair/shared";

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
  const match = options.find(
    (v) =>
      v.available > 0 &&
      (!texture || texture === v.attributes.Texture?.toLowerCase()),
  );
  return {
    id: match?.id,
    notice:
      !match && texture ? "No available option matches that texture." : "",
  };
}

export function optionHref(slug: string, option: ShareOption) {
  return `/shop/${encodeURIComponent(slug)}?${new URLSearchParams({
    variant: option.id,
    v: option.revision,
  })}`;
}

export function shareText(
  origin: string,
  slug: string,
  name: string,
  option: ShareOption,
) {
  const url = new URL(optionHref(slug, option), new URL(origin).origin);
  const description = describeOptions(option.attributes);
  const link = url.href;
  return {
    link,
    enquiry: `Is this ${name} option available for pickup or delivery?\n${[description, `SKU: ${option.sku}`].filter(Boolean).join(" · ")}\n${link}`,
  };
}

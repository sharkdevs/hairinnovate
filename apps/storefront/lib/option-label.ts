import type { RetailVariant } from "@hair/contracts";
import { describeOptions } from "@hair/shared";
import { byLength } from "./hair-length";

/** Plain-text money for places a component can't render, such as a select option. Matches RetailMoney. */
export function moneyText(amount: string, currency: string) {
  const [whole, fraction = ""] = amount.split(".");
  return `${currency === "KES" ? "KSh" : currency} ${whole!.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${fraction.padEnd(2, "0")}`;
}

/** The attributes whose values differ between options, such as only Length when every option is one texture. */
function differences(options: readonly Pick<OptionChoice, "attributes">[]) {
  const keys = new Set(options.flatMap((o) => Object.keys(o.attributes)));
  return [...keys].filter(
    (key) => new Set(options.map((o) => o.attributes[key] ?? "")).size > 1,
  );
}

/** "4 lengths" when only the length differs, otherwise "4 options": a card's summary, never a stock figure. */
export function optionCount(
  options: readonly Pick<OptionChoice, "attributes">[],
) {
  const varying = differences(options);
  const noun =
    varying.length === 1 && varying[0] === "Length" ? "length" : "option";
  return `${options.length} ${noun}${options.length === 1 ? "" : "s"}`;
}

export type OptionChoice = Pick<
  RetailVariant,
  "id" | "sku" | "attributes" | "price" | "currency" | "available"
>;

/**
 * Shortest length first, each named in full by its options (`label`) and by only what tells it apart from the
 * others (`short`, e.g. "18 in" when every option is the same texture). Two that read the same add the SKU.
 */
export function labelledOptions<T extends OptionChoice>(options: readonly T[]) {
  const varying = differences(options);
  const named = byLength(options).map((o) => {
    const label = describeOptions(o.attributes) || "Standard option";
    const short = Object.entries(o.attributes)
      .filter(([key]) => varying.includes(key))
      .map(([, value]) => value)
      .join(" · ");
    return { ...o, label, short: short || label };
  });
  const apart = (o: (typeof named)[number], key: "label" | "short") =>
    named.some((x) => x !== o && x[key] === o[key])
      ? `${o[key]} (${o.sku})`
      : o[key];
  return named.map((o) => ({
    ...o,
    label: apart(o, "label"),
    short: apart(o, "short"),
  }));
}

export function stockText(available: number, counted?: string) {
  return available < 1
    ? "unavailable"
    : counted
      ? `${available} counted ${counted}`
      : `${available} available`;
}

/**
 * The option a one-click add uses: the lowest-priced available option, first in display order on a tie, the
 * same one a product card's "From" price and the product page's starting choice describe.
 */
export function advertisedOption<T extends OptionChoice>(
  options: readonly T[],
) {
  return options
    .filter((o) => o.available > 0)
    .reduce<T | undefined>(
      (best, o) => (!best || Number(o.price) < Number(best.price) ? o : best),
      undefined,
    );
}

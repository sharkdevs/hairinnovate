import { customKinds } from "./service-request";

export type ServiceOffer = {
  id: string;
  name: string;
  kind: string;
  indicativePrice?: string | null;
  currency?: string;
};
export type NeedId = "fit" | "refresh" | "custom";
export type Need = {
  id: NeedId;
  title: string;
  summary: string;
  /** What to put in the request so the team can assess it. */
  describe: string[];
  custom: boolean;
  /** Preferred service names for a general need; a general assessment is the fallback. */
  names?: RegExp;
};

export const needs: readonly Need[] = [
  {
    id: "fit",
    title: "Fit or adjust a wig",
    summary: "For a wig or unit that slips, pinches or doesn’t sit right.",
    describe: [
      "Which piece it is, such as a lace front or closure wig, and its length.",
      "What feels wrong: too tight, too loose, slipping or lifting at the lace.",
      "Your cap size, if you know it.",
    ],
    custom: false,
    names: /\b(fit|fitting|install|adjust)/i,
  },
  {
    id: "refresh",
    title: "Refresh a piece you own",
    summary:
      "For hair that has lost its shape, tangles easily or needs restyling.",
    describe: [
      "The texture, length and colour of the piece.",
      "Roughly how long, and how often, it has been worn.",
      "How you would like it to look afterwards.",
    ],
    custom: false,
    names: /\b(refresh|wash|restyl|revamp|revive|treat|maint|repair)/i,
  },
  {
    id: "custom",
    title: "Order a custom wig",
    summary: "For a unit made to your specification, from style to lace.",
    describe: [
      "The style and length you want, with the texture and colour.",
      "Your cap and lace preferences, if you have them.",
      "At least one entry in the custom wig specification below.",
    ],
    custom: true,
  },
];

export const findNeed = (id: unknown) =>
  typeof id === "string" ? needs.find((n) => n.id === id) : undefined;

/**
 * The offered service a need opens, or none. A custom need prefers a custom wig service. A general
 * need takes a service named for it, else a general assessment that isn't named for another need;
 * an unrelated service is never substituted, so an unmatched need leaves the shopper to choose.
 */
export function serviceForNeed<T extends ServiceOffer>(
  need: Need,
  offers: readonly T[],
): T | undefined {
  if (need.custom)
    return (
      offers.find((o) => o.kind === "CUSTOM_WIG") ??
      offers.find((o) => customKinds.includes(o.kind))
    );
  const general = offers.filter((o) => !customKinds.includes(o.kind));
  return (
    (need.names && general.find((o) => need.names!.test(o.name))) ??
    general.find(
      (o) =>
        /\bassess/i.test(o.name) &&
        !needs.some((other) => other !== need && other.names?.test(o.name)),
    )
  );
}

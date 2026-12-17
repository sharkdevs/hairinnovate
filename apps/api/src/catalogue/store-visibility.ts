import type { Prisma } from "@prisma/client";

/** An option a shopper can buy: active and priced above zero in KES. */
export const sellable = {
  active: true,
  price: { gt: 0 },
  currency: "KES",
} satisfies Prisma.ProductVariantWhereInput;
export const draftMarker = "Unverified research draft";
/** A product the public store shows: published, live category, at least one sellable option, never a research draft. */
export const visible = {
  published: true,
  archived: false,
  category: { archived: false },
  variants: { some: sellable },
  NOT: [
    { description: { contains: draftMarker, mode: "insensitive" } },
    { slug: { startsWith: "review-" }, researchLead: { isNot: null } },
  ],
} satisfies Prisma.ProductWhereInput;

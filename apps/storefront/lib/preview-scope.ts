import { catalogueSnapshotDate } from "@hair/shared";

/**
 * The dated merchant snapshot a local preview reads, or null for the synthetic pilot. Kept free of
 * React server-only imports so the request proxy and server actions name cookies the same way.
 * next.config.mjs refuses to start with an invalid date, so this cannot throw while serving.
 */
export function snapshotDate() {
  return catalogueSnapshotDate(process.env);
}

/**
 * Carts, accounts, orders, service cards and campaign referrals belong to one database. A snapshot
 * preview keeps its own cookies so switching a browser between previews neither breaks, replaces nor
 * credits the other's.
 */
export function cookieName(name: string) {
  const date = snapshotDate();
  return date ? `hi_${date.replaceAll("-", "")}_${name}` : `hi_${name}`;
}

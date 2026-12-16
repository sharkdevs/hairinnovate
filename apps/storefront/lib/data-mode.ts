import "server-only";
import { snapshotDate } from "./preview-scope";

export { cookieName } from "./preview-scope";

export type CatalogueSnapshot = {
  /** ISO date of the stock count, e.g. 2026-11-18. */
  date: string;
  /** "18 November 2026" */
  label: string;
  /** "18 Nov 2026" */
  short: string;
  /** "18 Nov", for tight labels next to the full date elsewhere on the page */
  day: string;
};

const format = (date: Date, month: "long" | "short") =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month,
    year: "numeric",
    timeZone: "UTC",
  }).format(date);

/**
 * A local preview of a dated merchant catalogue snapshot, or null for the synthetic pilot.
 * Set CATALOGUE_SNAPSHOT_DATE only on a shop whose API reads that snapshot's database.
 */
export function catalogueSnapshot(): CatalogueSnapshot | null {
  const raw = snapshotDate();
  if (!raw) return null;
  const date = new Date(`${raw}T00:00:00Z`);
  return {
    date: raw,
    label: format(date, "long"),
    short: format(date, "short"),
    day: new Intl.DateTimeFormat("en-GB", {
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    }).format(date),
  };
}

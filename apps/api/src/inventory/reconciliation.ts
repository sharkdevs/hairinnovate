import { Prisma, type PrismaClient } from "@prisma/client";
import type { z } from "zod";
import type { stockPageInput } from "./inputs";

type ReconciledBalance = {
  variantId: string;
  locationId: string;
  sku: string;
  onHand: number;
  reserved: number;
  unavailable: number;
  ledgerOnHand: number;
  activeReserved: number;
  ledgerUnavailable: number;
  matches: boolean;
};

export async function reconciliation(
  db: Pick<PrismaClient, "$queryRaw">,
  branchId: string,
  page: z.infer<typeof stockPageInput>,
) {
  const variant = page.variantId
    ? Prisma.sql`AND "variantId" = ${page.variantId}::uuid`
    : Prisma.empty;
  const location = page.locationId
    ? Prisma.sql`AND id = ${page.locationId}::uuid`
    : Prisma.empty;
  // A single statement gives projection, movements and holds one MVCC snapshot. Start from all
  // sources (not just balances) so a missing projection cannot disappear from the report.
  const items = await db.$queryRaw<ReconciledBalance[]>`
    WITH sites AS (
      SELECT id FROM "Location" WHERE "branchId" = ${branchId}::uuid ${location}
    ), keys AS (
      SELECT "variantId", "locationId" FROM "InventoryBalance" WHERE "locationId" IN (SELECT id FROM sites) ${variant}
      UNION
      SELECT "variantId", "locationId" FROM "InventoryMovement" WHERE "locationId" IN (SELECT id FROM sites) ${variant}
      UNION
      SELECT "variantId", "locationId" FROM "StockReservation" WHERE "locationId" IN (SELECT id FROM sites) ${variant}
      ORDER BY "locationId", "variantId" LIMIT ${page.limit} OFFSET ${page.offset}
    )
    SELECT k.*, v.sku, COALESCE(b."onHand", 0) AS "onHand", COALESCE(b.reserved, 0) AS reserved,
      COALESCE(b.unavailable, 0) AS unavailable,
      m.units::float8 AS "ledgerOnHand", r.units::float8 AS "activeReserved", m.quarantine::float8 AS "ledgerUnavailable",
      (b.id IS NOT NULL AND b."onHand" = m.units AND b.reserved = r.units AND b.unavailable = m.quarantine) AS matches
    FROM keys k JOIN "ProductVariant" v ON v.id = k."variantId" LEFT JOIN "InventoryBalance" b USING ("variantId", "locationId")
    CROSS JOIN LATERAL (
      SELECT COALESCE(sum("quantityDelta"), 0) AS units, COALESCE(sum("unavailableDelta"), 0) AS quarantine
      FROM "InventoryMovement" WHERE "variantId" = k."variantId" AND "locationId" = k."locationId"
    ) m
    CROSS JOIN LATERAL (
      SELECT COALESCE(sum(quantity), 0) AS units FROM "StockReservation"
      WHERE "variantId" = k."variantId" AND "locationId" = k."locationId" AND status = 'ACTIVE'
    ) r ORDER BY k."locationId", k."variantId"`;
  return { items };
}

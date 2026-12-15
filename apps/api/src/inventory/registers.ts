import type {
  Balance,
  Movement,
  RegisterPage,
} from "@hair/contracts/stockroom";
import { Prisma, type PrismaClient } from "@prisma/client";
import type { z } from "zod";
import type { balancePageInput, stockPageInput } from "./inputs";

export type StockPage = z.infer<typeof stockPageInput>;

export function pageOf<T>(rows: T[], limit: number): RegisterPage<T> {
  return { items: rows.slice(0, limit), hasMore: rows.length > limit };
}

// Both Prisma contains and PostgreSQL ILIKE interpret %, _ and backslash.
export function contains(q?: string) {
  return q
    ? { contains: q.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const }
    : undefined;
}

export function skuFilter(q?: string) {
  const filter = contains(q);
  return filter
    ? Prisma.sql`AND v.sku ILIKE ${`%${filter.contains}%`}`
    : Prisma.empty;
}

export async function balances(
  db: PrismaClient,
  branchId: string,
  {
    variantId,
    locationId,
    q,
    lowStock,
    limit,
    offset,
  }: z.infer<typeof balancePageInput>,
) {
  const rows = await db.$queryRaw<Balance[]>`
    WITH stock AS (
      SELECT b."variantId", v.sku, b."locationId", l.name AS "locationName",
        b."onHand", b.reserved, b.unavailable, b."reorderThreshold",
        b."onHand" - b.reserved - b.unavailable AS available
      FROM "InventoryBalance" b
      JOIN "Location" l ON l.id = b."locationId"
      JOIN "ProductVariant" v ON v.id = b."variantId"
      WHERE l."branchId" = ${branchId}::uuid ${skuFilter(q)}
        ${variantId ? Prisma.sql`AND b."variantId" = ${variantId}::uuid` : Prisma.empty}
        ${locationId ? Prisma.sql`AND b."locationId" = ${locationId}::uuid` : Prisma.empty}
    )
    SELECT *, COALESCE(available <= "reorderThreshold", false) AS "lowStock" FROM stock
    ${lowStock === "true" ? Prisma.sql`WHERE available <= "reorderThreshold"` : Prisma.empty}
    ORDER BY "locationId", "variantId" LIMIT ${limit + 1} OFFSET ${offset}`;
  return pageOf(rows, limit);
}

export async function movements(
  db: PrismaClient,
  branchId: string,
  { variantId, locationId, q, limit, offset }: StockPage,
) {
  // Resolve polymorphic references only for this page. Never project the source
  // document itself (which can contain prices or customer details).
  type Row = Omit<Movement, "createdAt"> & { createdAt: Date };
  const rows = await db.$queryRaw<Row[]>`
    WITH page AS (
      SELECT m.id, m.type, m."variantId", v.sku, m."locationId", l.name AS "locationName",
        m."quantityDelta", m."unavailableDelta", m.reason, m."actorId",
        m."referenceId", m."referenceType", m."createdAt"
      FROM "InventoryMovement" m
      JOIN "Location" l ON l.id = m."locationId"
      JOIN "ProductVariant" v ON v.id = m."variantId"
      WHERE l."branchId" = ${branchId}::uuid ${skuFilter(q)}
        ${variantId ? Prisma.sql`AND m."variantId" = ${variantId}::uuid` : Prisma.empty}
        ${locationId ? Prisma.sql`AND m."locationId" = ${locationId}::uuid` : Prisma.empty}
      ORDER BY m."createdAt" DESC, m.id DESC LIMIT ${limit + 1} OFFSET ${offset}
    )
    SELECT p.*, u.name AS "actorName",
      COALESCE(s.name || ' · ' || g."deliveryReference", o."orderNumber",
        src.name || ' to ' || dest.name, j."jobNumber",
        'Count ' || c."countedOnHand" || ' (expected ' || c."expectedOnHand" || ')') AS source
    FROM page p
    LEFT JOIN "User" u ON u.id = p."actorId"
    LEFT JOIN "GoodsReceipt" g ON p."referenceType" = 'GOODS_RECEIPT'
      AND g.id = p."referenceId" AND g."locationId" = p."locationId"
    LEFT JOIN "Supplier" s ON s.id = g."supplierId" AND s."branchId" = ${branchId}::uuid
    LEFT JOIN "StockTransfer" t ON p."referenceType" = 'STOCK_TRANSFER' AND t.id = p."referenceId"
    LEFT JOIN "Location" src ON src.id = t."fromLocationId" AND src."branchId" = ${branchId}::uuid
    LEFT JOIN "Location" dest ON dest.id = t."toLocationId" AND dest."branchId" = ${branchId}::uuid
    LEFT JOIN "StockCountLine" c ON p."referenceType" = 'STOCK_COUNT'
      AND c."countId" = p."referenceId" AND c."variantId" = p."variantId"
      AND EXISTS (SELECT 1 FROM "StockCount" sc WHERE sc.id = c."countId" AND sc."locationId" = p."locationId")
    LEFT JOIN "MaterialConsumption" mc ON p."referenceType" = 'MATERIAL_CONSUMPTION'
      AND mc.id = p."referenceId" AND mc."locationId" = p."locationId"
    LEFT JOIN "ServiceJob" j ON j.id = mc."jobId" AND j."branchId" = ${branchId}::uuid
    LEFT JOIN "StockReservation" r ON p."referenceType" = 'STOCK_RESERVATION'
      AND r.id = p."referenceId" AND r."locationId" = p."locationId"
    LEFT JOIN "ReturnLine" rl ON p."referenceType" = 'RETURN' AND rl.id = p."referenceId"
    LEFT JOIN "OrderItem" oi ON oi.id = rl."orderItemId"
    LEFT JOIN "Order" o ON o."branchId" = ${branchId}::uuid AND o.id =
      COALESCE(r."orderId", oi."orderId", CASE WHEN p."referenceType" = 'ORDER' THEN p."referenceId" END)
    ORDER BY p."createdAt" DESC, p.id DESC`;
  return pageOf(rows, limit);
}

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { id, type Tx } from "./db-helpers";

/** Call only with a customer selected by authorized staff or authenticated as the buyer. */
export async function tradeLinePrice(
  tx: Tx,
  customerId: string,
  variantId: string,
  quantity: number,
  branchId: string,
) {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10000)
    throw new BadRequestException("Invalid quantity");
  const line = await tradeLineTerms(tx, customerId, variantId, branchId);
  if (!line)
    throw new ForbiddenException(
      "No approved trade price for this customer and item",
    );
  if (quantity < line.minimum)
    throw new ConflictException("Trade minimum not met");
  return { unitPrice: line.unitPrice, currency: line.currency };
}

/** The buyer's own approved terms, or null. Same caller restriction as tradeLinePrice. */
export async function tradeLineTerms(
  tx: Tx,
  customerId: string,
  variantId: string,
  branchId: string,
) {
  const [line] = await tx.$queryRaw<
    { unitPrice: Prisma.Decimal; currency: string; minimum: number }[]
  >`
    SELECT i.price AS "unitPrice", p.currency, GREATEST(i."minimumQuantity", t."minimumUnits") AS minimum
      FROM "TradeAccount" a JOIN "TradePriceList" t ON a."priceListId" = t.id
      JOIN "PriceList" p ON t."priceListId" = p.id JOIN "PriceListItem" i ON i."priceListId" = p.id
      JOIN "ProductVariant" v ON i."variantId" = v.id JOIN "Product" prod ON prod.id = v."productId"
      JOIN "Branch" b ON b.id = t."branchId"
      WHERE a."customerId" = ${id(customerId)}::uuid AND t."branchId" = ${id(branchId)}::uuid
        AND i."variantId" = ${id(variantId)}::uuid AND a.status = 'APPROVED' AND t.active AND p.active AND v.active
        AND i.currency = p.currency AND p.currency = v.currency AND p.currency = 'KES' AND i.price > 0
        AND NOT prod.archived AND b.active
      FOR SHARE OF a,t,p,i,v,prod,b`;
  return line ?? null;
}

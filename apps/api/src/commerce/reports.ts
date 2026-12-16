import { BadRequestException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { read, report } from "./input";
import { fixed, requireStaff, type Staff, type Tx } from "./shared";

type Row = {
  channel: string;
  currency: string;
  orderCount: number;
  gross: Prisma.Decimal;
  paid: Prisma.Decimal;
  refunded: Prisma.Decimal;
  balance: Prisma.Decimal;
  net: Prisma.Decimal;
  collected: Prisma.Decimal;
  exceptions: number;
  cost?: Prisma.Decimal | null;
  margin?: Prisma.Decimal | null;
};

function salesCohort(branchId: string, from: Date, to: Date) {
  return Prisma.sql`SELECT o.* FROM "Order" o WHERE o."branchId"=${branchId}::uuid
    AND o."createdAt">=${from} AND o."createdAt"<${to} AND o.status NOT IN ('PENDING_PAYMENT','CANCELLED')`;
}

// Keep one row per order before joining split tenders and approved reversals.
function salesFacts(branchId: string, from: Date, to: Date) {
  return Prisma.sql`cohort AS (${salesCohort(branchId, from, to)}), tenders AS (
      SELECT p."orderId",SUM(p.captured) AS paid,SUM(p.refunded) AS reversed,bool_and(p.currency=o.currency) AS currency_ok FROM "Payment" p
      JOIN cohort o ON o.id=p."orderId" GROUP BY p."orderId"
    ), reversals AS (
      SELECT p."orderId",SUM(r.amount) AS refunded,bool_and(r.currency=p.currency) AS currency_ok FROM "Refund" r JOIN "Payment" p ON p.id=r."paymentId"
      JOIN cohort o ON o.id=p."orderId" WHERE r.status='APPROVED' GROUP BY p."orderId"
    )`;
}

const totals = Prisma.sql`SUM(o.total) AS gross,
      SUM(COALESCE(r.refunded,0)) AS refunded,
      SUM(o.total-COALESCE(t.paid,0)) AS balance,
      SUM(COALESCE(t.paid,0)-COALESCE(r.refunded,0)) AS collected`;

/** Order-created cohort, not a payment-date cashbook. Excludes unaccepted/cancelled orders. */
export async function salesReport(
  tx: Tx,
  actor: Staff,
  query: unknown,
  costs = false,
) {
  const branchId = requireStaff(
    actor,
    "reports.read",
    ...(costs ? ["cost.read"] : []),
  );
  const q = read(report, query);
  const to = q.to ? new Date(q.to) : new Date();
  const from = q.from ? new Date(q.from) : new Date(+to - 30 * 86_400_000);
  if (+from >= +to || +to - +from > 366 * 86_400_000)
    throw new BadRequestException("Select a period of at most 366 days");
  // Match inventory to each original SKU/source. Aggregate tenders, approved reversals and units independently
  // before joining them to orders; joining the raw facts multiplies totals for split tenders and multiple lines.
  const rows = await tx.$queryRaw<Row[]>(Prisma.sql`
    WITH ${salesFacts(branchId, from, to)}, dispositions AS (
      SELECT l."orderId",bool_and(CASE WHEN rl.disposition='DISCARD' THEN m.id IS NULL
        ELSE COALESCE(m."quantityDelta"=rl.quantity AND m."variantId"=l."variantId" AND m."locationId"=o."locationId"
          AND ((rl.disposition='RESTOCK' AND m.type='RETURN' AND m."unavailableDelta"=0)
          OR (rl.disposition='QUARANTINE' AND m.type='RETURN_DAMAGED' AND m."unavailableDelta"=rl.quantity)),false) END) AS matched
      FROM "ReturnLine" rl JOIN "Refund" r ON rl."refundId"=r.id AND r.status='APPROVED'
      JOIN "OrderItem" l ON l.id=rl."orderItemId" JOIN cohort o ON o.id=l."orderId"
      LEFT JOIN "InventoryMovement" m ON m."referenceType"='RETURN' AND m."referenceId"=rl.id GROUP BY l."orderId"
    ), lines AS (
      SELECT l."orderId",l.id,l.quantity,l."lineTotal",l."unitPrice",COALESCE(-SUM(m."quantityDelta"),0) AS sold
      ${
        costs
          ? Prisma.sql`, CASE WHEN COUNT(m.id)>0 AND COUNT(m."unitCost")=COUNT(m.id) AND bool_and(m.currency=o.currency)
        THEN SUM(-m."quantityDelta"*m."unitCost") END AS cost`
          : Prisma.empty
      }

      FROM cohort o JOIN "OrderItem" l ON l."orderId"=o.id
      LEFT JOIN "StockReservation" s ON s."orderId"=o.id AND s."variantId"=l."variantId" AND s."locationId"=o."locationId"
      LEFT JOIN "InventoryMovement" m ON m.type='SALE' AND m."variantId"=l."variantId" AND m."locationId"=o."locationId" AND
        ((o."cartId" IS NOT NULL AND m."referenceType"='STOCK_RESERVATION' AND m."referenceId"=s.id)
        OR (o."cartId" IS NULL AND m."referenceType"='ORDER' AND m."referenceId"=o.id))
      GROUP BY l."orderId",l.id,l.quantity
    ), goods AS (
      SELECT "orderId",bool_and(sold=quantity AND "lineTotal"=quantity*"unitPrice") AS matched,SUM("lineTotal") AS subtotal
      ${costs ? Prisma.sql`, CASE WHEN COUNT(cost)=COUNT(*) AND bool_and(sold=quantity) THEN SUM(cost) END AS cost` : Prisma.empty}
      FROM lines GROUP BY "orderId"
    )
    SELECT o.channel::text AS channel,o.currency,COUNT(*)::int AS "orderCount",${totals},
      SUM(COALESCE(t.paid,0)) AS paid,SUM(o.total-COALESCE(r.refunded,0)) AS net,
      COUNT(*) FILTER(WHERE g.matched IS NOT TRUE OR d.matched IS FALSE OR t.currency_ok IS FALSE OR r.currency_ok IS FALSE
        OR g.subtotal<>o.subtotal OR o.total<>o.subtotal+o."deliveryFee"+COALESCE(o."taxTotal",0)-o."discountTotal"
        OR o.paid<>COALESCE(t.paid,0)
        OR o.refunded<>COALESCE(r.refunded,0) OR COALESCE(t.reversed,0)<>COALESCE(r.refunded,0))::int AS exceptions
      ${
        costs
          ? Prisma.sql`, CASE WHEN COUNT(g.cost)=COUNT(*) AND SUM(COALESCE(r.refunded,0))=0 THEN SUM(g.cost) END AS cost,
        CASE WHEN COUNT(g.cost)=COUNT(*) AND SUM(COALESCE(r.refunded,0))=0
        THEN SUM(o.subtotal-o."discountTotal"-g.cost) END AS margin`
          : Prisma.empty
      }
    FROM cohort o LEFT JOIN tenders t ON t."orderId"=o.id LEFT JOIN reversals r ON r."orderId"=o.id
    LEFT JOIN goods g ON g."orderId"=o.id LEFT JOIN dispositions d ON d."orderId"=o.id GROUP BY o.currency,o.channel ORDER BY o.currency,o.channel`);
  return {
    from: from.toISOString(),
    to: to.toISOString(),
    basis: "ORDER_CREATED",
    rows: rows.map((r) => ({
      currency: r.currency,
      channel: r.channel,
      orderCount: r.orderCount,
      gross: fixed(r.gross),
      paid: fixed(r.paid),
      refunded: fixed(r.refunded),
      net: fixed(r.net),
      collected: fixed(r.collected),
      balance: fixed(r.balance),
      reconciliationExceptions: r.exceptions,
      ...(costs
        ? {
            cost: r.cost?.toFixed(2) ?? null,
            margin: r.margin?.toFixed(2) ?? null,
          }
        : {}),
    })),
  };
}

export async function branchOverview(tx: Tx, actor: Staff, query: unknown) {
  const sales = await salesReport(tx, actor, query);
  const branchId = requireStaff(actor, "reports.read");
  const from = new Date(sales.from),
    to = new Date(sales.to);
  const prior = new Date(+from - (+to - +from));
  // NULL groups the entire preceding interval, even when the boundary is mid-day.
  // Only days with orders are returned, at most 367 Nairobi dates per currency.
  const buckets = await tx.$queryRaw<
    (Pick<Row, "currency" | "gross" | "collected" | "balance" | "refunded"> & {
      date: string | null;
    })[]
  >(Prisma.sql`
    WITH ${salesFacts(branchId, prior, to)}
    SELECT CASE WHEN o."createdAt" >= ${from}
      THEN to_char(o."createdAt" AT TIME ZONE 'Africa/Nairobi', 'YYYY-MM-DD') END AS date,
      o.currency, ${totals}
    FROM cohort o LEFT JOIN tenders t ON t."orderId"=o.id LEFT JOIN reversals r ON r."orderId"=o.id
    GROUP BY 1, o.currency ORDER BY 1, o.currency`);
  const daily = [],
    previous = [];
  for (const bucket of buckets) {
    const amounts = {
      currency: bucket.currency,
      gross: fixed(bucket.gross),
      collected: fixed(bucket.collected),
      refunded: fixed(bucket.refunded),
      balance: fixed(bucket.balance),
    };
    if (bucket.date === null) previous.push(amounts);
    else daily.push({ date: bucket.date, ...amounts });
  }
  const attribution = await tx.$queryRaw<
    {
      kind: "LANDING" | "MANUAL";
      source: string | null;
      campaign: string | null;
      currency: string;
      orderCount: number;
    }[]
  >(Prisma.sql`
    WITH cohort AS (${salesCohort(branchId, from, to)}),
    touches AS (
      SELECT o.id, o.currency, 'LANDING' AS kind, o.source, o.campaign FROM cohort o WHERE o."cartId" IS NOT NULL
      UNION ALL
      SELECT o.id, o.currency, 'MANUAL', a.source, a.campaign FROM cohort o
        JOIN "AttributionTouchpoint" a ON a."orderId"=o.id AND a."customerId"=o."customerId"
        JOIN "Conversation" c ON c.id=a."conversationId" AND c."branchId"=o."branchId" AND c."customerId"=o."customerId"
    ), counts AS (
      SELECT kind, currency, source, campaign, COUNT(DISTINCT id)::int AS "orderCount"
      FROM touches GROUP BY kind, currency, source, campaign
    ), ranked AS (
      SELECT *, row_number() OVER (PARTITION BY currency, kind ORDER BY "orderCount" DESC, source NULLS LAST, campaign NULLS LAST) AS rank
      FROM counts
    )
    SELECT kind, currency, source, campaign, "orderCount" FROM ranked
    WHERE rank<=10 ORDER BY currency, kind, rank`);
  return {
    ...sales,
    attribution,
    daily,
    previous: { from: prior.toISOString(), to: sales.from, rows: previous },
  };
}

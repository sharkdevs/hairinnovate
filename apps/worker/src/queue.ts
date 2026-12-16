import type { PrismaClient } from "@prisma/client";

type QueueSnapshot = {
  noticePending: number;
  noticeDue: number;
  noticeRetry: number;
  noticeFailed: number;
  noticeOldestOverdueMs: number;
  ordersDue: number;
  reservationsDue: number;
  expiryOldestOverdueMs: number;
};

export async function readWorkerQueue(
  db: PrismaClient,
): Promise<QueueSnapshot> {
  return db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SET LOCAL statement_timeout = '2s'`;
      const [snapshot] = await tx.$queryRaw<QueueSnapshot[]>`
      WITH pending AS (
        SELECT status, "nextAttemptAt" FROM "Notification" n
        WHERE status IN ('QUEUED', 'RETRY') AND EXISTS (
          SELECT 1 FROM "OutboxEvent" e WHERE e.type = 'NotificationRequested'
            AND e."processedAt" IS NULL AND e."aggregateId" = n.id
        )
      ), expiry AS (
        SELECT 'order' AS kind, "expiresAt" FROM "Order"
        WHERE status = 'PENDING_PAYMENT' AND "expiresAt" <= statement_timestamp()
        UNION ALL
        SELECT 'reservation', "expiresAt" FROM "StockReservation"
        WHERE status = 'ACTIVE' AND "expiresAt" <= statement_timestamp()
      )
      SELECT * FROM (
        SELECT count(*)::float8 AS "noticePending",
          (count(*) FILTER (WHERE "nextAttemptAt" <= statement_timestamp()))::float8 AS "noticeDue",
          (count(*) FILTER (WHERE status = 'RETRY'))::float8 AS "noticeRetry",
          greatest(0, floor(extract(epoch FROM statement_timestamp() - min("nextAttemptAt")) * 1000))::float8 AS "noticeOldestOverdueMs",
          (SELECT count(*)::float8 FROM "Notification" WHERE status = 'FAILED') AS "noticeFailed"
        FROM pending
      ) notices CROSS JOIN (
        SELECT (count(*) FILTER (WHERE kind = 'order'))::float8 AS "ordersDue",
          (count(*) FILTER (WHERE kind = 'reservation'))::float8 AS "reservationsDue",
          coalesce(floor(extract(epoch FROM statement_timestamp() - min("expiresAt")) * 1000), 0)::float8 AS "expiryOldestOverdueMs"
        FROM expiry
      ) holds`;
      return snapshot;
    },
    { maxWait: 1000, timeout: 3000 },
  );
}

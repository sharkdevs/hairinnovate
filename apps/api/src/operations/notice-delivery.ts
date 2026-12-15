import { Prisma, type PrismaClient } from "@prisma/client";
import type { Tx } from "./db-helpers";
import { lockCustomer } from "./notifications";

async function recordOfflineReceipt(tx: Tx, notificationId: string) {
  // The offline provider has no recipient address, message body, SDK or network transport.
  await tx.offlineNoticeReceipt.createMany({
    data: [{ notificationId }],
    skipDuplicates: true,
  });
}

export async function processOfflineNotice(
  db: PrismaClient,
  eventId?: string,
  record = recordOfflineReceipt,
) {
  return db.$transaction(
    async (tx) => {
      const [request] = await tx.$queryRaw<
        { id: string; notificationId: string; now: Date }[]
      >`
      SELECT e.id, n.id AS "notificationId", clock_timestamp() AS "now"
      FROM "OutboxEvent" e JOIN "Notification" n ON e."aggregateId" = n.id
      WHERE e.type = 'NotificationRequested' AND e."processedAt" IS NULL
        AND (n.status NOT IN ('QUEUED', 'RETRY') OR n."nextAttemptAt" <= clock_timestamp())
        ${eventId ? Prisma.sql`AND e.id = ${eventId}::uuid` : Prisma.empty}
      ORDER BY e."createdAt", e.id LIMIT 1 FOR UPDATE OF e, n SKIP LOCKED`;
      if (!request) return false;
      const where = { id: request.notificationId };
      const notice = await tx.notification.findUniqueOrThrow({
        where,
        select: {
          status: true,
          attempts: true,
          customerId: true,
          consent: {
            select: {
              customerId: true,
              sequence: true,
              channel: true,
              purpose: true,
              granted: true,
            },
          },
          template: { select: { channel: true, purpose: true, active: true } },
        },
      });
      const finish = () =>
        tx.outboxEvent.update({
          where: { id: request.id },
          data: { processedAt: request.now },
          select: { id: true },
        });
      // Historical simulations, exhausted attempts and replayed requests are never dispatched again.
      if (notice.status !== "QUEUED" && notice.status !== "RETRY") {
        await finish();
        return true;
      }

      await lockCustomer(tx, notice.customerId);
      const { consent, template } = notice;
      const validGrant =
        consent?.granted &&
        consent.customerId === notice.customerId &&
        template.purpose === consent.purpose &&
        template.channel === consent.channel &&
        !(await tx.customerConsent.findFirst({
          where: {
            customerId: notice.customerId,
            purpose: template.purpose,
            channel: template.channel,
            granted: false,
            sequence: { gt: consent.sequence },
          },
          select: { id: true },
        }));
      if (!template.active || !validGrant) {
        await tx.notification.update({
          where,
          data: {
            status: "SUPPRESSED",
            nextAttemptAt: null,
            reasonCode: !template.active
              ? "TEMPLATE_INACTIVE"
              : "CONSENT_WITHDRAWN",
          },
        });
        await finish();
        return true;
      }
      const attempts = notice.attempts + 1;
      // A provider insert can abort a PostgreSQL transaction. Recover its savepoint before persisting retry state.
      await tx.$executeRaw`SAVEPOINT offline_receipt`;
      try {
        await record(tx, request.notificationId);
      } catch {
        await tx.$executeRaw`ROLLBACK TO SAVEPOINT offline_receipt`;
        const exhausted = attempts >= 3;
        const [failure] = await tx.$queryRaw<
          { at: Date }[]
        >`SELECT clock_timestamp() AS at`;
        await tx.notification.update({
          where,
          data: {
            attempts,
            reasonCode: "OFFLINE_RECEIPT_FAILED",
            status: exhausted ? "FAILED" : "RETRY",
            nextAttemptAt: exhausted
              ? null
              : new Date(failure!.at.getTime() + 10_000 * 2 ** (attempts - 1)),
          },
        });
        if (exhausted) await finish();
        return true;
      }
      await tx.notification.update({
        where,
        data: {
          attempts,
          status: "RECORDED_OFFLINE",
          reasonCode: null,
          nextAttemptAt: null,
        },
      });
      await finish();
      return true;
    },
    { timeout: 30_000 },
  );
}

export async function drainOfflineNotices(db: PrismaClient) {
  let processed = 0;
  while (processed < 50 && (await processOfflineNotice(db))) processed++;
  return processed;
}

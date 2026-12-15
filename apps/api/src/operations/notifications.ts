import { ConflictException } from "@nestjs/common";
import type { NotificationTemplate, Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { missing, type Tx } from "./db-helpers";
import { noticeTemplate } from "./notice-templates";

export async function lockCustomer(tx: Tx, customerId: string) {
  // Serialize opt-ins, withdrawals and delivery without conflicting with FK key-share locks.
  const [row] = await tx.$queryRaw<{ now: Date }[]>`
    SELECT clock_timestamp() AS "now" FROM "Customer" WHERE id = ${customerId}::uuid FOR NO KEY UPDATE`;
  if (!row) throw missing();
  return row.now;
}

type Recipient = { customerId: string; branchId: string };
const noticeResult = { id: true, status: true } as const;

async function enqueue(
  tx: Tx,
  recipient: Recipient,
  template: NotificationTemplate,
  reference: string,
  origin: { actorId: string } | { sourceEventId: string },
) {
  const now = await lockCustomer(tx, recipient.customerId);
  const consent = await tx.customerConsent.findFirst({
    where: {
      customerId: recipient.customerId,
      channel: template.channel,
      purpose: template.purpose,
    },
    orderBy: { sequence: "desc" },
    select: { id: true, granted: true },
  });
  if (!consent?.granted) {
    if ("actorId" in origin)
      throw new ConflictException(
        "Current consent is required for this channel and purpose",
      );
    return null;
  }
  const manual = "actorId" in origin;
  const key = { customerId: recipient.customerId, templateId: template.id };
  // A staff reference may contain a contact detail. Keep only a branch-bound digest for deduplication.
  const storedReference = manual
    ? `staff:${createHash("sha256").update(`${recipient.branchId}:${reference}`).digest("hex")}`
    : reference;
  const prior = await tx.notification.findFirst({
    where: {
      ...key,
      OR: [
        { reference: storedReference },
        ...(manual ? [{ reference, status: "SIMULATED" }] : []),
      ],
    },
    select: { ...noticeResult, branchId: true },
  });
  if (prior) {
    if (prior.branchId !== recipient.branchId) throw missing();
    return { id: prior.id, status: prior.status };
  }
  const notice = await tx.notification.create({
    data: {
      ...key,
      reference: storedReference,
      ...origin,
      branchId: recipient.branchId,
      consentId: consent.id,
      status: "QUEUED",
      nextAttemptAt: now,
    },
    select: noticeResult,
  });
  await tx.outboxEvent.create({
    data: {
      type: "NotificationRequested",
      aggregateId: notice.id,
      payload: { notificationId: notice.id, deliveryMode: "OFFLINE" },
    },
  });
  return notice;
}

export async function simulate(
  tx: Tx,
  recipient: Recipient,
  templateId: string,
  reference: string,
  actorId: string,
) {
  const template = await tx.notificationTemplate.findFirst({
    where: { id: templateId, active: true },
  });
  if (
    !template ||
    template.channel === "PHOTO" ||
    template.purpose === "INTAKE"
  )
    throw missing();
  return enqueue(tx, recipient, template, reference, { actorId });
}

async function eventRecipient(tx: Tx, type: string, id: string) {
  const select = { branchId: true, customerId: true } as const;
  if (type.startsWith("ServiceJob"))
    return tx.serviceJob.findUniqueOrThrow({ where: { id }, select });
  if (type === "RefundRecorded") {
    const refund = await tx.refund.findUniqueOrThrow({
      where: { id },
      select: { payment: { select: { order: { select } } } },
    });
    return refund.payment.order;
  }
  if (type.startsWith("Payment")) {
    const payment = await tx.payment.findUniqueOrThrow({
      where: { id },
      select: { order: { select } },
    });
    return payment.order;
  }
  return tx.order.findUniqueOrThrow({ where: { id }, select });
}

// Publish the original fact and, when authorized, the delivery request in the same transaction.
export async function publishNoticeEvent(
  tx: Tx,
  type: string,
  aggregateId: string,
  payload: Prisma.InputJsonObject = {},
) {
  const source = await tx.outboxEvent.create({
    data: { type, aggregateId, payload },
    select: { id: true },
  });
  const code = noticeTemplate(type, payload.to);
  if (!code) return;
  const template = await tx.notificationTemplate.findFirst({
    where: {
      code,
      active: true,
      purpose: "TRANSACTIONAL",
      channel: { not: "PHOTO" },
    },
  });
  if (!template) return;
  const recipient = await eventRecipient(tx, type, aggregateId);
  if (recipient.customerId)
    await enqueue(
      tx,
      { branchId: recipient.branchId, customerId: recipient.customerId },
      template,
      type === "RefundRecorded" ? `refund:${aggregateId}` : source.id,
      { sourceEventId: source.id },
    );
}

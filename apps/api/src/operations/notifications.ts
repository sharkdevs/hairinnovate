import { ConflictException } from "@nestjs/common";
import type { ContactChannel, ConsentPurpose } from "@prisma/client";
import { missing, type Tx } from "./db-helpers";

export async function lockCustomer(tx: Tx, customerId: string) {
  await tx.$queryRaw`SELECT id FROM "Customer" WHERE id = ${customerId}::uuid FOR UPDATE`;
}

export async function granted(
  tx: Tx,
  customerId: string,
  channel: ContactChannel,
  purpose: ConsentPurpose,
) {
  return (
    (
      await tx.customerConsent.findFirst({
        where: { customerId, channel, purpose },
        orderBy: { sequence: "desc" },
        select: { granted: true },
      })
    )?.granted === true
  );
}

export async function simulate(
  tx: Tx,
  customerId: string,
  templateId: string,
  reference: string,
  actorId: string,
  requireConsent = true,
) {
  await lockCustomer(tx, customerId);
  const template = await tx.notificationTemplate.findFirst({
    where: { id: templateId, active: true },
  });
  if (
    !template ||
    template.channel === "PHOTO" ||
    template.purpose === "INTAKE"
  )
    throw missing();
  if (!(await granted(tx, customerId, template.channel, template.purpose))) {
    if (!requireConsent) return null;
    throw new ConflictException(
      "Current consent is required for this channel and purpose",
    );
  }
  const key = { customerId, templateId, reference };
  const prior = await tx.notification.findUnique({
    where: { customerId_templateId_reference: key },
  });
  if (prior) return prior;
  const notice = await tx.notification.create({
    data: { ...key, actorId, status: "SIMULATED" },
  });
  await tx.outboxEvent.create({
    data: {
      type: "NotificationRequested",
      aggregateId: notice.id,
      payload: { notificationId: notice.id, deliveryMode: "SIMULATED" },
    },
  });
  return notice;
}

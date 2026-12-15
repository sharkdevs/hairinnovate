import type { Prisma } from "@prisma/client";

const events: Record<string, string> = {
  OrderCreated: "ORDER_CREATED",
  OrderConfirmed: "ORDER_CONFIRMED",
  OrderCancelled: "ORDER_CANCELLED",
  PaymentConfirmed: "PAYMENT_CONFIRMED",
  PaymentFailed: "PAYMENT_FAILED",
  RefundRecorded: "ORDER_REFUNDED",
  ServiceJobCreated: "SERVICE_RECEIVED",
  ServiceJobCompleted: "SERVICE_COMPLETED",
};
const stages: Record<string, Record<string, string>> = {
  OrderStatusChanged: {
    PROCESSING: "ORDER_PROCESSING",
    READY_FOR_PICKUP: "ORDER_READY_FOR_PICKUP",
    READY_FOR_DISPATCH: "ORDER_READY_FOR_DISPATCH",
    SHIPPED: "ORDER_SHIPPED",
    COMPLETED: "ORDER_COMPLETED",
  },
  ServiceJobStatusChanged: {
    AWAITING_CUSTOMER_APPROVAL: "SERVICE_QUOTE_READY",
    APPROVED: "SERVICE_APPROVED",
    IN_PROGRESS: "SERVICE_IN_PROGRESS",
    READY_FOR_COLLECTION: "SERVICE_READY",
    ON_HOLD: "SERVICE_ON_HOLD",
    CANCELLED: "SERVICE_CANCELLED",
  },
};

export function noticeTemplate(type: string, to: unknown) {
  return (
    events[type] ?? (typeof to === "string" ? stages[type]?.[to] : undefined)
  );
}

// Only the guarded synthetic seed and disposable integration fixtures install these.
export async function seedOfflineNoticeTemplates(tx: Prisma.TransactionClient) {
  const codes = [
    ...Object.values(events),
    ...Object.values(stages).flatMap(Object.values),
  ];
  await tx.notificationTemplate.createMany({
    data: codes.map((code) => ({
      code,
      channel: "SMS",
      purpose: "TRANSACTIONAL",
      active: true,
    })),
    skipDuplicates: true,
  });
}

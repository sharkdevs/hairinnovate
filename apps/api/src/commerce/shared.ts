import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import {
  Prisma,
  type CommerceOrderState,
  type Order,
  type Payment,
  type CommercePaymentState,
  type PrismaClient,
} from "@prisma/client";
import { randomUUID } from "node:crypto";
import { fingerprint, matchesCapability, money } from "./rules";
import { read, uuid } from "./input";

export type Tx = Prisma.TransactionClient;
// Multiple bounded SKU lines post movements, histories and the outbox in one transaction.
export function commerceTx<T>(
  db: PrismaClient,
  work: (tx: Tx) => Promise<T>,
  options?: { isolationLevel?: Prisma.TransactionIsolationLevel },
) {
  return db.$transaction(work, { maxWait: 5000, timeout: 30000, ...options });
}
export interface Staff {
  id: string;
  branchId: string | null;
  permissions: string[];
}
export function requireStaff(actor: Staff, ...permissions: string[]) {
  if (
    !actor?.branchId ||
    !permissions.every((p) => actor.permissions.includes(p))
  )
    throw new ForbiddenException();
  return actor.branchId;
}
export function requireTestMode() {
  if (
    process.env.NODE_ENV === "production" ||
    !(
      ["local", "test"].includes(process.env.APP_ENV ?? "") ||
      (!process.env.APP_ENV &&
        ["test", "development"].includes(process.env.NODE_ENV ?? ""))
    )
  ) {
    throw new ServiceUnavailableException(
      "Commerce settlement is enabled only in an explicit offline development or test environment",
    );
  }
}
export function callbackSecret() {
  requireTestMode();
  const value = process.env.COMMERCE_TEST_CALLBACK_SECRET;
  if (!value || value.length < 32)
    throw new ServiceUnavailableException(
      "Test payment adapter not configured",
    );
  return value;
}
export const missing = () => new NotFoundException("Record not found");
export const conflict = (message: string) => new ConflictException(message);
export const reference = (prefix: string) =>
  `${prefix}-${randomUUID().replaceAll("-", "").slice(0, 24)}`;
export function boundedMoney(value: bigint) {
  try {
    return money(value);
  } catch {
    throw conflict("Amount outside allowed range");
  }
}
export const fixed = (value: Prisma.Decimal) => value.toFixed(2);
export async function dbTime(tx: Tx) {
  const rows = await tx.$queryRaw<
    { now: Date }[]
  >`SELECT clock_timestamp() AS "now"`;
  return rows[0]!.now;
}
export async function lock(tx: Tx, resource: string) {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${resource}, 0))`;
}
export async function once<R>(
  tx: Tx,
  scope: string,
  key: string | undefined,
  input: unknown,
  run: () => Promise<R>,
): Promise<R> {
  const checked = read(uuid, key);
  await lock(tx, `commerce:${scope}:${checked}`);
  const where = { scope_key: { scope, key: checked } };
  const existing = await tx.idempotencyKey.findUnique({ where });
  const digest = fingerprint(input);
  if (existing) {
    const stored = existing.response as { digest?: string; result?: R } | null;
    if (!stored || stored.digest !== digest || !("result" in stored))
      throw conflict("Conflicting idempotency key");
    return stored.result as R;
  }
  const result = await run();
  await tx.idempotencyKey.create({
    data: {
      scope,
      key: checked,
      response: { digest, result } as unknown as Prisma.InputJsonValue,
    },
  });
  return result;
}
export async function event(
  tx: Tx,
  type: string,
  aggregateId: string,
  payload: Prisma.InputJsonObject = {},
) {
  await tx.outboxEvent.create({ data: { type, aggregateId, payload } });
}
export async function audit(
  tx: Tx,
  actorId: string,
  action: string,
  entityType: string,
  entityId: string,
  details?: Prisma.InputJsonObject,
) {
  await tx.auditEvent.create({
    data: { actorId, action, entityType, entityId, details },
  });
}
export async function state(
  tx: Tx,
  order: Order,
  to: CommerceOrderState,
  actorId?: string,
  reason?: string,
) {
  await tx.order.update({ where: { id: order.id }, data: { status: to } });
  await tx.orderStatusHistory.create({
    data: {
      orderId: order.id,
      fromStatus: order.status,
      toStatus: to,
      actorId,
      reason,
    },
  });
  await event(
    tx,
    `Order${to === "CONFIRMED" ? "Confirmed" : to === "CANCELLED" ? "Cancelled" : "StatusChanged"}`,
    order.id,
    { from: order.status, to },
  );
}
export async function paymentState(
  tx: Tx,
  payment: Payment,
  to: CommercePaymentState,
  actorId?: string,
) {
  await tx.payment.update({ where: { id: payment.id }, data: { status: to } });
  await tx.paymentHistory.create({
    data: {
      paymentId: payment.id,
      fromStatus: payment.status,
      toStatus: to,
      actorId,
    },
  });
}
export async function scopedOrder(tx: Tx, actor: Staff, id: string) {
  await lock(tx, `order:${id}`);
  const order = await tx.order.findFirst({
    where: { id, branchId: requireStaff(actor) },
  });
  if (!order) throw missing();
  return order;
}
export async function guestOrder(
  tx: Tx,
  orderNumber: string,
  token: string | undefined,
  forWrite = false,
) {
  let order = await tx.order.findUnique({ where: { orderNumber } });
  if (!order || !matchesCapability(token, order.lookupTokenHash))
    throw missing();
  if (forWrite) {
    await lock(tx, `order:${order.id}`);
    order = await tx.order.findUniqueOrThrow({ where: { id: order.id } });
  }
  return order;
}
export async function location(
  tx: Tx,
  staffBranch?: string,
  explicit?: string,
) {
  const place = await tx.location.findFirst({
    where: {
      ...(explicit
        ? { id: explicit }
        : { code: process.env.PILOT_LOCATION_CODE || "NBO-SHOP" }),
      branchId: staffBranch,
      active: true,
      branch: { active: true },
    },
    select: { id: true, branchId: true },
  });
  if (!place) {
    if (explicit) throw missing();
    throw new ServiceUnavailableException(
      "Configure an active pilot stock location for this branch",
    );
  }
  return place;
}
export const summary = (order: Order) => ({
  id: order.id,
  orderNumber: order.orderNumber,
  channel: order.channel,
  status: order.status,
  paymentStatus: order.paymentStatus,
  total: fixed(order.total),
  paid: fixed(order.paid),
  refunded: fixed(order.refunded),
  balance:
    order.status === "CANCELLED"
      ? "0.00"
      : fixed(order.total.minus(order.paid)),
  currency: order.currency,
  createdAt: order.createdAt.toISOString(),
});

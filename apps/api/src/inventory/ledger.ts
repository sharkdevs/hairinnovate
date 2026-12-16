import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from "@nestjs/common";
import {
  Prisma,
  type InventoryBalance,
  type InventoryMovementType,
  type PrismaClient,
  type StockReservation,
} from "@prisma/client";

type Tx = Prisma.TransactionClient;
type StockKey = { variantId: string; locationId: string };
const maxQuantity = 2_147_483_647;

const referenceTypes = {
  OPENING: "OPENING",
  ADJUSTMENT: "ADJUSTMENT",
  RECEIPT: "GOODS_RECEIPT",
  RECEIPT_DAMAGED: "GOODS_RECEIPT",
  TRANSFER_OUT: "STOCK_TRANSFER",
  TRANSFER_IN: "STOCK_TRANSFER",
  COUNT: "STOCK_COUNT",
  SALE: "ORDER",
  RETURN: "RETURN",
  RETURN_DAMAGED: "RETURN",
  MATERIAL: "MATERIAL_CONSUMPTION",
} satisfies Record<InventoryMovementType, string>;

export async function lockBalance(tx: Tx, key: StockKey, create = false) {
  const { variantId, locationId } = key;
  if (create) {
    // ON CONFLICT handles concurrent first receipts without aborting the caller's transaction.
    await tx.inventoryBalance.createMany({
      data: [{ variantId, locationId }],
      skipDuplicates: true,
    });
  }
  const [balance] = await tx.$queryRaw<InventoryBalance[]>`
    SELECT * FROM "InventoryBalance" WHERE "variantId" = ${variantId}::uuid
      AND "locationId" = ${locationId}::uuid FOR UPDATE`;
  if (!balance) throw new ConflictException("Insufficient stock at location");
  return balance;
}

export const available = (
  b: Pick<InventoryBalance, "onHand" | "reserved" | "unavailable">,
) => b.onHand - b.reserved - b.unavailable;

type MovementInput = StockKey & {
  quantityDelta: number;
  reason: string;
  referenceId: string;
  type: InventoryMovementType;
  actorId?: string;
  bucket?: "AVAILABLE" | "UNAVAILABLE";
  unitCost?: Prisma.Decimal | string;
};

async function appendMovement(
  tx: Tx,
  b: InventoryBalance,
  input: MovementInput,
  referenceType: string,
) {
  const { quantityDelta, type, variantId, locationId, referenceId, actorId } =
    input;
  const reason = input.reason.trim();
  if (
    !Number.isInteger(quantityDelta) ||
    quantityDelta === 0 ||
    Math.abs(quantityDelta) > maxQuantity ||
    !Object.hasOwn(referenceTypes, type) ||
    !reason.length ||
    reason.length > 500
  ) {
    throw new BadRequestException("Invalid stock movement");
  }
  if (input.bucket !== undefined && type !== "ADJUSTMENT") {
    throw new BadRequestException("Stock bucket is only valid for adjustments");
  }
  if (type !== "ADJUSTMENT" && type !== "COUNT") {
    const isDebit =
      type === "MATERIAL" || type === "SALE" || type === "TRANSFER_OUT";
    if (isDebit ? quantityDelta > 0 : quantityDelta < 0)
      throw new BadRequestException("Invalid stock movement direction");
  }
  if (
    [
      "ADJUSTMENT",
      "COUNT",
      "RECEIPT",
      "RECEIPT_DAMAGED",
      "TRANSFER_OUT",
      "TRANSFER_IN",
      "MATERIAL",
    ].includes(type) &&
    !actorId
  ) {
    throw new BadRequestException("Staff actor required");
  }
  const unitCost =
    input.unitCost === undefined ? null : new Prisma.Decimal(input.unitCost);
  if (
    unitCost &&
    (!unitCost.isFinite() ||
      unitCost.lt(0) ||
      unitCost.gte("1000000000000") ||
      unitCost.dp() > 2)
  ) {
    throw new BadRequestException("Invalid unit cost");
  }
  const unavailableDelta =
    type === "RECEIPT_DAMAGED" ||
    type === "RETURN_DAMAGED" ||
    input.bucket === "UNAVAILABLE"
      ? quantityDelta
      : 0;
  const prior = await tx.inventoryMovement.findUnique({
    where: {
      variantId_locationId_type_referenceId: {
        variantId,
        locationId,
        type,
        referenceId,
      },
    },
  });
  if (prior) {
    if (
      prior.quantityDelta !== quantityDelta ||
      prior.unavailableDelta !== unavailableDelta ||
      prior.reason !== reason ||
      prior.actorId !== (actorId ?? null) ||
      prior.referenceType !== referenceType ||
      prior.unitCost?.toString() !== unitCost?.toString()
    ) {
      throw new ConflictException(
        "Conflicting reuse of stock movement reference",
      );
    }
    return prior;
  }
  if (
    b.unavailable + unavailableDelta < 0 ||
    available(b) + quantityDelta - unavailableDelta < 0 ||
    b.onHand + quantityDelta > maxQuantity
  ) {
    throw new ConflictException("Insufficient stock or stock limit exceeded");
  }
  await tx.inventoryBalance.update({
    where: { id: b.id },
    data: {
      onHand: { increment: quantityDelta },
      unavailable: { increment: unavailableDelta },
    },
  });
  return tx.inventoryMovement.create({
    data: {
      variantId,
      locationId,
      type,
      referenceId,
      referenceType,
      quantityDelta,
      unavailableDelta,
      actorId,
      reason,
      unitCost,
    },
  });
}

export async function postMovement(tx: Tx, input: MovementInput) {
  const balance = await lockBalance(tx, input, input.quantityDelta > 0);
  return appendMovement(tx, balance, input, referenceTypes[input.type]);
}

async function databaseTime(tx: Tx) {
  const [row] = await tx.$queryRaw<
    { now: Date }[]
  >`SELECT clock_timestamp() AS "now"`;
  return row!.now;
}

export async function reserve(
  tx: Tx,
  input: StockKey & { orderId: string; quantity: number; expiresAt: Date },
) {
  const { orderId, variantId, locationId, quantity, expiresAt } = input;
  if (
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity > maxQuantity ||
    !Number.isFinite(expiresAt?.getTime())
  ) {
    throw new BadRequestException("Invalid reservation");
  }
  const balance = await lockBalance(tx, input);
  const now = await databaseTime(tx);
  if (expiresAt <= now)
    throw new ConflictException("Reservation deadline has passed");
  const order = await tx.order.findFirst({
    where: { id: orderId, locationId, location: { active: true } },
    select: { id: true },
  });
  if (!order)
    throw new ConflictException("Order does not match the stock location");
  const prior = await tx.stockReservation.findUnique({
    where: {
      orderId_variantId_locationId: { orderId, variantId, locationId },
    },
  });
  if (prior) {
    if (
      prior.status === "ACTIVE" &&
      prior.quantity === quantity &&
      +prior.expiresAt === +expiresAt
    )
      return prior;
    throw new ConflictException("Conflicting reservation for order line");
  }
  if (quantity > available(balance))
    throw new ConflictException("Insufficient stock at location");
  await tx.inventoryBalance.update({
    where: { id: balance.id },
    data: { reserved: { increment: quantity } },
  });
  const reservation = await tx.stockReservation.create({
    data: {
      orderId,
      variantId,
      locationId,
      quantity,
      expiresAt,
      history: { create: { status: "ACTIVE" } },
    },
  });
  await reservationEvent(tx, reservation, "StockReserved");
  return reservation;
}

async function reservationEvent(tx: Tx, r: StockReservation, type: string) {
  await tx.outboxEvent.create({
    data: {
      type,
      aggregateId: r.id,
      payload: {
        orderId: r.orderId,
        variantId: r.variantId,
        locationId: r.locationId,
        quantity: r.quantity,
      },
    },
  });
}

async function lockedReservation(tx: Tx, id: string) {
  const [r] = await tx.$queryRaw<
    StockReservation[]
  >`SELECT * FROM "StockReservation" WHERE id = ${id}::uuid FOR UPDATE`;
  if (!r) throw new NotFoundException("Reservation not found");
  return r;
}

async function removeHold(
  tx: Tx,
  r: StockReservation,
  balance: InventoryBalance,
) {
  if (r.quantity < 1 || balance.reserved < r.quantity)
    throw new ConflictException(
      "Reservation projection requires reconciliation",
    );
  return tx.inventoryBalance.update({
    where: { id: balance.id },
    data: { reserved: { decrement: r.quantity } },
  });
}

export async function commitReservation(tx: Tx, id: string, actorId?: string) {
  const r = await lockedReservation(tx, id);
  if (r.status === "COMMITTED") return r;
  if (r.status !== "ACTIVE")
    throw new ConflictException("Reservation cannot be committed");
  const b = await lockBalance(tx, r);
  if (r.expiresAt <= (await databaseTime(tx)))
    throw new ConflictException("Reservation has expired");
  const released = await removeHold(tx, r, b);
  await appendMovement(
    tx,
    released,
    {
      variantId: r.variantId,
      locationId: r.locationId,
      type: "SALE",
      quantityDelta: -r.quantity,
      referenceId: r.id,
      reason: "Order reservation committed",
      actorId,
    },
    "STOCK_RESERVATION",
  );
  const result = await tx.stockReservation.update({
    where: { id },
    data: {
      status: "COMMITTED",
      history: { create: { status: "COMMITTED", actorId } },
    },
  });
  await reservationEvent(tx, result, "StockReservationCommitted");
  return result;
}

export async function releaseReservation(tx: Tx, id: string, expired = false) {
  const r = await lockedReservation(tx, id);
  if (r.status === "RELEASED" || r.status === "EXPIRED") return r;
  if (r.status !== "ACTIVE")
    throw new ConflictException("Committed reservation cannot be released");
  const b = await lockBalance(tx, r);
  if (expired && r.expiresAt > (await databaseTime(tx)))
    throw new ConflictException("Reservation is not due for expiry");
  await removeHold(tx, r, b);
  const status = expired ? "EXPIRED" : "RELEASED";
  const result = await tx.stockReservation.update({
    where: { id },
    data: { status, history: { create: { status } } },
  });
  await reservationEvent(
    tx,
    result,
    expired ? "StockReservationExpired" : "StockReservationReleased",
  );
  return result;
}

export async function expireReservations(db: PrismaClient) {
  // One hold per transaction: parallel workers skip claimed rows and never hold a batch of balance locks.
  let count = 0;
  while (count < 100) {
    const released = await db.$transaction(async (tx) => {
      const [r] = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "StockReservation" WHERE status = 'ACTIVE' AND "expiresAt" <= statement_timestamp()
        ORDER BY "expiresAt", id LIMIT 1 FOR UPDATE SKIP LOCKED`;
      if (!r) return false;
      await releaseReservation(tx, r.id, true);
      return true;
    });
    if (!released) break;
    count++;
  }
  return count;
}

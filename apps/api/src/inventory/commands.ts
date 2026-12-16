import { createHash } from "node:crypto";
import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "@nestjs/common";
import { Prisma, type PrismaClient } from "@prisma/client";
import type { z } from "zod";
import {
  countInput,
  commandKey,
  orderInput,
  parse,
  receiptInput,
  thresholdInput,
  transferInput,
} from "./inputs";
import { lockBalance, postMovement } from "./ledger";

type Tx = Prisma.TransactionClient;
export type StockStaff = {
  id: string;
  branchId: string | null;
  permissions: readonly string[];
};

export function staffBranch(actor: StockStaff) {
  if (!actor.branchId)
    throw new ForbiddenException("Branch assignment required");
  return actor.branchId;
}

export async function assertLocations(
  tx: Tx,
  actor: StockStaff,
  ...locations: string[]
) {
  const ids = [...new Set(locations)].sort();
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`SELECT id FROM "Location" WHERE active AND "branchId" = ${staffBranch(actor)}::uuid
    AND id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))}) ORDER BY id FOR SHARE`;
  if (rows.length !== ids.length)
    throw new NotFoundException("Location not found in branch");
}

export async function command(
  db: PrismaClient,
  actor: StockStaff,
  operation: string,
  keyHeader: unknown,
  body: unknown,
  apply: (
    tx: Tx,
  ) => Promise<{ id: string; auditDetails?: Prisma.InputJsonObject }>,
) {
  const branchId = staffBranch(actor);
  const key = parse(
    commandKey,
    keyHeader,
    "A valid UUID Idempotency-Key header is required",
  );
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([branchId, body]))
    .digest("hex");
  try {
    return await db.$transaction(
      async (tx) => {
        // The command row does not exist on the first attempt. Serialize concurrent retries before posting.
        const lockKey = `${actor.id}:${operation}:${key}`;
        await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))::text`;
        const prior = await tx.inventoryCommand.findUnique({
          where: {
            actorId_operation_key: { actorId: actor.id, operation, key },
          },
        });
        if (prior) {
          if (prior.fingerprint !== fingerprint)
            throw new ConflictException("Conflicting reuse of idempotency key");
          return { id: prior.resultId };
        }
        const { id, auditDetails } = await apply(tx);
        await tx.inventoryCommand.create({
          data: {
            actorId: actor.id,
            operation,
            key,
            fingerprint,
            resultId: id,
          },
        });
        const event = commandEvents[operation];
        if (!event) throw new Error("Unregistered inventory command");
        await tx.auditEvent.create({
          data: {
            actorId: actor.id,
            action: operation,
            entityType: event.entity,
            entityId: id,
            details: auditDetails,
          },
        });
        await tx.outboxEvent.create({
          data: { type: event.name, aggregateId: id, payload: { branchId } },
        });
        return { id };
      },
      { timeout: 15_000 },
    );
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === "P2002")
        throw new ConflictException("Inventory document already exists");
      if (error.code === "P2003" || error.code === "P2025")
        throw new NotFoundException("Referenced inventory record not found");
      if (error.code === "P2034")
        throw new ConflictException("Stock changed concurrently; retry");
    }
    throw error;
  }
}

const commandEvents: Record<string, { entity: string; name: string }> = {
  "inventory.adjust": {
    entity: "InventoryMovement",
    name: "InventoryAdjusted",
  },
  "inventory.count": { entity: "StockCount", name: "StockCountPosted" },
  "inventory.threshold": {
    entity: "InventoryBalance",
    name: "StockThresholdChanged",
  },
  "inventory.transfer": { entity: "StockTransfer", name: "StockTransferred" },
  "inventory.receive": { entity: "GoodsReceipt", name: "InventoryReceived" },
  "procurement.supplier": { entity: "Supplier", name: "SupplierCreated" },
  "procurement.purchase-order": {
    entity: "PurchaseOrder",
    name: "PurchaseOrderCreated",
  },
};

export async function setThreshold(
  tx: Tx,
  actor: StockStaff,
  input: z.infer<typeof thresholdInput>,
) {
  const { locationId, variantId, expectedThreshold, reorderThreshold } = input;
  await assertLocations(tx, actor, locationId);
  const balance = await lockBalance(tx, { locationId, variantId });
  if (balance.reorderThreshold !== expectedThreshold)
    throw new ConflictException(
      "Reorder threshold changed; refresh and review",
    );
  await tx.inventoryBalance.update({
    where: { id: balance.id },
    data: { reorderThreshold },
  });
  return { id: balance.id, auditDetails: input };
}

export async function transfer(
  tx: Tx,
  actor: StockStaff,
  input: z.infer<typeof transferInput>,
) {
  const { variantId, fromLocationId, toLocationId, quantity, reason } = input;
  await assertLocations(tx, actor, fromLocationId, toLocationId);
  // Opposite transfers must acquire both balance locks in the same order.
  for (const locationId of [fromLocationId, toLocationId].sort()) {
    await lockBalance(
      tx,
      { variantId, locationId },
      locationId === toLocationId,
    );
  }
  const { id } = await tx.stockTransfer.create({
    data: { ...input, actorId: actor.id },
    select: { id: true },
  });
  const common = { variantId, reason, referenceId: id, actorId: actor.id };
  await postMovement(tx, {
    ...common,
    locationId: fromLocationId,
    quantityDelta: -quantity,
    type: "TRANSFER_OUT",
  });
  await postMovement(tx, {
    ...common,
    locationId: toLocationId,
    quantityDelta: quantity,
    type: "TRANSFER_IN",
  });
  return { id };
}

export async function recordCount(
  tx: Tx,
  actor: StockStaff,
  input: z.infer<typeof countInput>,
) {
  const { locationId, reason } = input;
  await assertLocations(tx, actor, locationId);
  const { id } = await tx.stockCount.create({
    data: { locationId, reason, actorId: actor.id },
    select: { id: true },
  });
  for (const line of [...input.lines].sort(byVariant)) {
    const b = await lockBalance(
      tx,
      { locationId, variantId: line.variantId },
      true,
    );
    if (line.expectedOnHand !== b.onHand)
      throw new ConflictException(
        "Stock changed since count; recount required",
      );
    const delta = line.countedOnHand - b.onHand;
    await tx.stockCountLine.create({ data: { countId: id, ...line } });
    if (delta)
      await postMovement(tx, {
        variantId: line.variantId,
        locationId,
        quantityDelta: delta,
        actorId: actor.id,
        type: "COUNT",
        reason,
        referenceId: id,
      });
  }
  return { id };
}

function byVariant(a: { variantId: string }, b: { variantId: string }) {
  return a.variantId.localeCompare(b.variantId);
}

async function assertSupplier(tx: Tx, actor: StockStaff, id: string) {
  const supplier = await tx.supplier.findFirst({
    where: { id, branchId: staffBranch(actor) },
    select: { id: true },
  });
  if (!supplier) throw new NotFoundException("Supplier not found in branch");
}

export function assertCostWrite(
  actor: StockStaff,
  lines: { unitCost?: string }[],
) {
  if (
    lines.some((x) => x.unitCost !== undefined) &&
    !actor.permissions.includes("cost.read")
  ) {
    throw new ForbiddenException("Cost permission required");
  }
}

export async function purchaseOrder(
  tx: Tx,
  actor: StockStaff,
  input: z.infer<typeof orderInput>,
) {
  const { supplierId, locationId, lines } = input;
  await assertLocations(tx, actor, locationId);
  await assertSupplier(tx, actor, supplierId);
  return tx.purchaseOrder.create({
    data: {
      supplierId,
      locationId,
      actorId: actor.id,
      lines: { create: lines },
    },
    select: { id: true },
  });
}

export async function receive(
  tx: Tx,
  actor: StockStaff,
  input: z.infer<typeof receiptInput>,
) {
  const { supplierId, locationId, purchaseOrderId, deliveryReference } = input;
  await assertLocations(tx, actor, locationId);
  await assertSupplier(tx, actor, supplierId);
  if (purchaseOrderId) {
    const [order] = await tx.$queryRaw<{ id: string; status: string }[]>`
      SELECT id, status FROM "PurchaseOrder" WHERE id = ${purchaseOrderId}::uuid
        AND "supplierId" = ${supplierId}::uuid AND "locationId" = ${locationId}::uuid FOR UPDATE`;
    if (!order)
      throw new NotFoundException("Matching purchase order not found");
    if (order.status === "RECEIVED")
      throw new ConflictException("Purchase order is already received");
  }
  const receipt = await tx.goodsReceipt.create({
    data: {
      supplierId,
      locationId,
      purchaseOrderId,
      deliveryReference,
      actorId: actor.id,
    },
    select: { id: true },
  });
  const poLines = purchaseOrderId
    ? await tx.purchaseOrderLine.findMany({ where: { purchaseOrderId } })
    : [];
  const bySku = new Map(poLines.map((x) => [x.variantId, x]));
  let deliveredSum = 0;
  for (const line of [...input.lines].sort(byVariant)) {
    const { variantId, accepted, damaged, short } = line;
    const ordered = bySku.get(variantId);
    const delivered = accepted + damaged;
    if (
      purchaseOrderId &&
      (!ordered ||
        delivered + short > ordered.quantity - ordered.receivedQuantity)
    ) {
      throw new ConflictException(
        "Receipt exceeds or does not match outstanding purchase order line",
      );
    }
    const unitCost = line.unitCost ?? ordered?.unitCost ?? undefined;
    await tx.goodsReceiptLine.create({
      data: {
        variantId,
        receiptId: receipt.id,
        purchaseOrderLineId: ordered?.id,
        accepted,
        damaged,
        short,
        unitCost,
      },
    });
    if (ordered && delivered) {
      await tx.purchaseOrderLine.update({
        where: { id: ordered.id },
        data: { receivedQuantity: { increment: delivered } },
      });
    }
    const common = {
      variantId,
      locationId,
      referenceId: receipt.id,
      actorId: actor.id,
      unitCost,
    };
    if (accepted)
      await postMovement(tx, {
        ...common,
        quantityDelta: accepted,
        reason: "Accepted on receipt",
        type: "RECEIPT",
      });
    if (damaged)
      await postMovement(tx, {
        ...common,
        quantityDelta: damaged,
        reason: "Damaged on receipt; quarantined",
        type: "RECEIPT_DAMAGED",
      });
    deliveredSum += delivered;
  }
  if (purchaseOrderId && deliveredSum) {
    const outstanding =
      poLines.reduce(
        (sum, line) => sum + line.quantity - line.receivedQuantity,
        0,
      ) - deliveredSum;
    await tx.purchaseOrder.update({
      where: { id: purchaseOrderId },
      data: { status: outstanding ? "PARTIALLY_RECEIVED" : "RECEIVED" },
    });
  }
  return receipt;
}

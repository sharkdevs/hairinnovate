import { randomUUID } from "node:crypto";
import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Module,
  NotFoundException,
  Param,
  Post,
  Query,
} from "@nestjs/common";
import { ApiHeader } from "@nestjs/swagger";
import { Db } from "../db";
import { Actor, Requires } from "../auth/access";
import {
  assertCostWrite,
  assertLocations,
  command,
  purchaseOrder,
  receive,
  recordCount,
  staffBranch,
  type StockStaff,
  transfer,
} from "./commands";
import {
  adjustmentInput,
  countInput,
  identifier,
  orderInput,
  pageInput,
  parse,
  receiptInput,
  stockPageInput,
  supplierInput,
  transferInput,
} from "./inputs";
import { available, postMovement } from "./ledger";
import { reconciliation } from "./reconciliation";

const CommandHeader = () =>
  ApiHeader({
    name: "Idempotency-Key",
    required: true,
    schema: { type: "string", format: "uuid" },
    description:
      "Supply a UUID for each new action. Reuse it with the same payload when retrying.",
  });

async function supplierChoices(db: Db, actor: StockStaff, query: unknown) {
  const { limit, offset } = parse(pageInput, query);
  return {
    items: await db.supplier.findMany({
      where: { branchId: staffBranch(actor) },
      take: limit,
      skip: offset,
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: { id: true, name: true },
    }),
  };
}

@Controller("admin/inventory")
export class InventoryController {
  constructor(@Inject(Db) private readonly db: Db) {}

  @Get()
  @Requires("inventory.read")
  async list(@Actor() actor: StockStaff, @Query() query: unknown) {
    const { limit, offset, variantId, locationId } = parse(
      stockPageInput,
      query,
    );
    const rows = await this.db.inventoryBalance.findMany({
      where: {
        variantId,
        locationId,
        location: { branchId: staffBranch(actor) },
      },
      take: limit,
      skip: offset,
      orderBy: [{ locationId: "asc" }, { variantId: "asc" }],
      select: {
        variantId: true,
        locationId: true,
        onHand: true,
        reserved: true,
        unavailable: true,
        variant: { select: { sku: true } },
      },
    });
    return {
      items: rows.map(({ variant, ...b }) => ({
        ...b,
        sku: variant.sku,
        available: available(b),
      })),
    };
  }

  @Get("locations")
  @Requires("inventory.read")
  async locations(@Actor() actor: StockStaff, @Query() query: unknown) {
    const { limit, offset } = parse(pageInput, query);
    return {
      items: await this.db.location.findMany({
        where: { branchId: staffBranch(actor), active: true },
        take: limit,
        skip: offset,
        orderBy: [{ name: "asc" }, { id: "asc" }],
        select: { id: true, name: true, branchId: true },
      }),
    };
  }

  @Get("movements")
  @Requires("inventory.read")
  async movements(@Actor() actor: StockStaff, @Query() query: unknown) {
    const { limit, offset, variantId, locationId } = parse(
      stockPageInput,
      query,
    );
    const rows = await this.db.inventoryMovement.findMany({
      where: {
        variantId,
        locationId,
        location: { branchId: staffBranch(actor) },
      },
      select: {
        id: true,
        type: true,
        variantId: true,
        locationId: true,
        quantityDelta: true,
        unavailableDelta: true,
        reason: true,
        actorId: true,
        referenceId: true,
        referenceType: true,
        createdAt: true,
        variant: { select: { sku: true } },
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: offset,
      take: limit,
    });
    return {
      items: rows.map(({ variant, ...m }) => ({ ...m, sku: variant.sku })),
    };
  }

  @Get("reconciliation")
  @Requires("inventory.read")
  reconcile(@Actor() actor: StockStaff, @Query() query: unknown) {
    return reconciliation(
      this.db,
      staffBranch(actor),
      parse(stockPageInput, query),
    );
  }

  @Post("adjustments")
  @CommandHeader()
  @Requires("inventory.adjust")
  adjust(
    @Actor() actor: StockStaff,
    @Body() raw: unknown,
    @Headers("idempotency-key") key?: string,
  ) {
    const input = parse(adjustmentInput, raw);
    return command(
      this.db,
      actor,
      "inventory.adjust",
      key,
      input,
      async (tx) => {
        await assertLocations(tx, actor, input.locationId);
        return postMovement(tx, {
          ...input,
          type: "ADJUSTMENT",
          actorId: actor.id,
          referenceId: randomUUID(),
        });
      },
    );
  }

  @Post("counts")
  @CommandHeader()
  @Requires("inventory.adjust")
  count(
    @Actor() actor: StockStaff,
    @Body() raw: unknown,
    @Headers("idempotency-key") key?: string,
  ) {
    const input = parse(countInput, raw);
    return command(this.db, actor, "inventory.count", key, input, (tx) =>
      recordCount(tx, actor, input),
    );
  }

  @Post("transfers")
  @CommandHeader()
  @Requires("inventory.transfer")
  transfer(
    @Actor() actor: StockStaff,
    @Body() raw: unknown,
    @Headers("idempotency-key") key?: string,
  ) {
    const input = parse(transferInput, raw);
    return command(this.db, actor, "inventory.transfer", key, input, (tx) =>
      transfer(tx, actor, input),
    );
  }

  @Post("receipts")
  @CommandHeader()
  @Requires("inventory.receive")
  receive(
    @Actor() actor: StockStaff,
    @Body() raw: unknown,
    @Headers("idempotency-key") key?: string,
  ) {
    const input = parse(receiptInput, raw);
    assertCostWrite(actor, input.lines);
    return command(this.db, actor, "inventory.receive", key, input, (tx) =>
      receive(tx, actor, input),
    );
  }

  @Get("receipt-suppliers")
  @Requires("inventory.receive")
  receiptSuppliers(@Actor() actor: StockStaff, @Query() query: unknown) {
    return supplierChoices(this.db, actor, query);
  }

  @Get("receipts")
  @Requires("inventory.read")
  async receipts(@Actor() actor: StockStaff, @Query() query: unknown) {
    const { limit, offset } = parse(pageInput, query);
    return {
      items: await this.db.goodsReceipt.findMany({
        where: { location: { branchId: staffBranch(actor) } },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: offset,
        take: limit,
        select: {
          id: true,
          locationId: true,
          supplierId: true,
          purchaseOrderId: true,
          actorId: true,
          deliveryReference: true,
          createdAt: true,
          lines: {
            select: {
              variantId: true,
              accepted: true,
              damaged: true,
              short: true,
            },
          },
        },
      }),
    };
  }
}

@Controller("admin/procurement")
export class ProcurementController {
  constructor(@Inject(Db) private readonly db: Db) {}

  @Get("suppliers")
  @Requires("procurement.manage")
  suppliers(@Actor() actor: StockStaff, @Query() query: unknown) {
    return supplierChoices(this.db, actor, query);
  }

  @Post("suppliers")
  @CommandHeader()
  @Requires("procurement.manage")
  supplier(
    @Actor() actor: StockStaff,
    @Body() raw: unknown,
    @Headers("idempotency-key") key?: string,
  ) {
    const input = parse(supplierInput, raw);
    return command(this.db, actor, "procurement.supplier", key, input, (tx) =>
      tx.supplier.create({
        data: { ...input, actorId: actor.id, branchId: staffBranch(actor) },
        select: { id: true },
      }),
    );
  }

  @Get("purchase-orders")
  @Requires("procurement.manage")
  async orders(@Actor() actor: StockStaff, @Query() query: unknown) {
    const { limit, offset } = parse(pageInput, query);
    const showCosts = actor.permissions.includes("cost.read");
    const rows = await this.db.purchaseOrder.findMany({
      where: { location: { branchId: staffBranch(actor) } },
      take: limit,
      skip: offset,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        id: true,
        supplierId: true,
        locationId: true,
        currency: true,
        status: true,
        createdAt: true,
        lines: {
          select: {
            variantId: true,
            quantity: true,
            receivedQuantity: true,
            unitCost: showCosts,
          },
        },
      },
    });
    return {
      items: rows.map(({ lines, ...order }) => ({
        ...order,
        lines: lines.map(({ unitCost, ...line }) => ({
          ...line,
          ...(showCosts ? { unitCost: unitCost?.toFixed(2) ?? null } : {}),
        })),
      })),
    };
  }

  @Post("purchase-orders")
  @CommandHeader()
  @Requires("procurement.manage")
  purchaseOrder(
    @Actor() actor: StockStaff,
    @Body() raw: unknown,
    @Headers("idempotency-key") key?: string,
  ) {
    const input = parse(orderInput, raw);
    assertCostWrite(actor, input.lines);
    return command(
      this.db,
      actor,
      "procurement.purchase-order",
      key,
      input,
      (tx) => purchaseOrder(tx, actor, input),
    );
  }

  @Get("purchase-orders/:id/costs")
  @Requires("cost.read")
  async costs(@Actor() actor: StockStaff, @Param("id") raw: string) {
    const id = parse(identifier, raw);
    const order = await this.db.purchaseOrder.findFirst({
      where: { id, location: { branchId: staffBranch(actor) } },
      select: {
        id: true,
        currency: true,
        lines: { select: { variantId: true, unitCost: true } },
      },
    });
    if (!order)
      throw new NotFoundException("Purchase order not found in branch");
    return {
      id: order.id,
      currency: order.currency,
      lines: order.lines.map(({ variantId, unitCost }) => ({
        variantId,
        unitCost: unitCost?.toFixed(2) ?? null,
      })),
    };
  }
}

@Module({ controllers: [InventoryController, ProcurementController] })
export class InventoryModule {}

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
  documentPageInput,
  identifier,
  orderInput,
  pageInput,
  parse,
  receiptInput,
  searchPageInput,
  stockPageInput,
  supplierInput,
  transferInput,
} from "./inputs";
import { available, postMovement } from "./ledger";
import { reconciliation } from "./reconciliation";
import { contains, movements, pageOf } from "./registers";

const CommandHeader = () =>
  ApiHeader({
    name: "Idempotency-Key",
    required: true,
    schema: { type: "string", format: "uuid" },
    description:
      "Supply a UUID for each new action. Reuse it with the same payload when retrying.",
  });

async function supplierChoices(db: Db, actor: StockStaff, query: unknown) {
  const { limit, offset, q } = parse(searchPageInput, query);
  return pageOf(
    await db.supplier.findMany({
      where: { branchId: staffBranch(actor), name: contains(q) },
      take: limit + 1,
      skip: offset,
      orderBy: [{ name: "asc" }, { id: "asc" }],
      select: { id: true, name: true },
    }),
    limit,
  );
}

function documentPage(actor: StockStaff, query: unknown) {
  const { limit, offset, q, variantId, locationId, supplier } = parse(
    documentPageInput,
    query,
  );
  const branchId = staffBranch(actor);
  const line = { variantId, variant: { sku: contains(q) } };
  return {
    limit,
    line,
    where: {
      locationId,
      location: { branchId },
      supplier: { branchId, name: contains(supplier) },
      lines: { some: line },
    },
    skip: offset,
    take: limit + 1,
    orderBy: [{ createdAt: "desc" as const }, { id: "desc" as const }],
  };
}

const names = {
  supplier: { select: { name: true } },
  location: { select: { name: true } },
  actor: { select: { name: true } },
} as const;

@Controller("admin/inventory")
export class InventoryController {
  constructor(@Inject(Db) private readonly db: Db) {}

  @Get()
  @Requires("inventory.read")
  async list(@Actor() actor: StockStaff, @Query() query: unknown) {
    const { limit, offset, variantId, locationId, q } = parse(
      stockPageInput,
      query,
    );
    const rows = await this.db.inventoryBalance.findMany({
      where: {
        variantId,
        variant: { sku: contains(q) },
        locationId,
        location: { branchId: staffBranch(actor) },
      },
      take: limit + 1,
      skip: offset,
      orderBy: [{ locationId: "asc" }, { variantId: "asc" }],
      select: {
        variantId: true,
        locationId: true,
        onHand: true,
        reserved: true,
        unavailable: true,
        variant: { select: { sku: true } },
        location: names.location,
      },
    });
    return pageOf(
      rows.map(({ variant, location, ...b }) => ({
        ...b,
        sku: variant.sku,
        locationName: location.name,
        available: available(b),
      })),
      limit,
    );
  }

  @Get("variants")
  @Requires("inventory.read", "catalogue.read")
  async variants(@Actor() actor: StockStaff, @Query() query: unknown) {
    const { limit, offset, q } = parse(searchPageInput, query);
    const branchId = staffBranch(actor);
    const rows = await this.db.productVariant.findMany({
      where: {
        OR: [
          { product: { archived: false } },
          { balances: { some: { location: { branchId } } } },
        ],
        ...(q && {
          AND: {
            OR: [{ sku: contains(q) }, { product: { name: contains(q) } }],
          },
        }),
      },
      take: limit + 1,
      skip: offset,
      orderBy: [{ sku: "asc" }, { id: "asc" }],
      select: { id: true, sku: true, product: { select: { name: true } } },
    });
    return pageOf(
      rows.map(({ id, sku, product }) => ({
        id,
        name: `${product.name} · ${sku}`,
      })),
      limit,
    );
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
    return movements(this.db, staffBranch(actor), parse(stockPageInput, query));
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
    const { limit, line, ...page } = documentPage(actor, query);
    return pageOf(
      await this.db.goodsReceipt.findMany({
        ...page,
        select: {
          ...names,
          id: true,
          locationId: true,
          supplierId: true,
          purchaseOrderId: true,
          actorId: true,
          deliveryReference: true,
          createdAt: true,
          lines: {
            where: line,
            orderBy: { variantId: "asc" },
            select: {
              variant: { select: { sku: true } },
              variantId: true,
              accepted: true,
              damaged: true,
              short: true,
            },
          },
        },
      }),
      limit,
    );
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
    const { limit, line, ...page } = documentPage(actor, query);
    const showCosts = actor.permissions.includes("cost.read");
    const rows = await this.db.purchaseOrder.findMany({
      ...page,
      select: {
        ...names,
        id: true,
        supplierId: true,
        locationId: true,
        currency: true,
        status: true,
        createdAt: true,
        lines: {
          where: line,
          orderBy: { variantId: "asc" },
          select: {
            variant: { select: { sku: true } },
            variantId: true,
            quantity: true,
            receivedQuantity: true,
            unitCost: showCosts,
          },
        },
      },
    });
    return pageOf(
      rows.map(({ lines, ...order }) => ({
        ...order,
        lines: lines.map(({ unitCost, ...line }) => ({
          ...line,
          ...(showCosts ? { unitCost: unitCost?.toFixed(2) ?? null } : {}),
        })),
      })),
      limit,
    );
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

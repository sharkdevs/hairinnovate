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
import { ApiTags } from "@nestjs/swagger";
import type { ReceiptOrder, RegisterPage } from "@hair/contracts/stockroom";
import type { SchemaObject } from "@nestjs/swagger/dist/interfaces/open-api-spec.interface";
import { Db } from "../db";
import { Actor, Requires } from "../auth/access";
import {
  Endpoint,
  idempotencyKey,
  listOf,
  moneySchema,
  objectOf,
  timestampSchema,
  uuidParam,
  uuidSchema,
} from "../openapi";
import {
  assertCostWrite,
  assertLocations,
  command,
  purchaseOrder,
  receive,
  recordCount,
  setThreshold,
  staffBranch,
  type StockStaff,
  transfer,
} from "./commands";
import {
  adjustmentInput,
  balancePageInput,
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
  thresholdInput,
  transferInput,
} from "./inputs";
import { postMovement } from "./ledger";
import { reconciliation } from "./reconciliation";
import { balances, contains, movements, pageOf } from "./registers";

const commandHeader = idempotencyKey(
  true,
  "Supply a new UUID for each new action. Retrying with the same key and an identical payload returns the original result without applying the change again; reusing the key with a different payload is rejected with 409. Keys are scoped to the signed-in user and the operation. A missing or malformed key is rejected with 400.",
);

const units = { type: "integer" } as const;
const text = { type: "string" } as const;
const flag = { type: "boolean" } as const;
const skuText = { type: "string", example: "WIG-BODYWAVE-18" } as const;
const locationName = { type: "string", example: "Main shop" } as const;
const nullable = (
  schema: SchemaObject,
  description?: string,
): SchemaObject => ({
  ...schema,
  nullable: true,
  ...(description ? { description } : {}),
});
const note = (schema: SchemaObject, description: string): SchemaObject => ({
  ...schema,
  description,
});

/** The register envelope: this page's rows and whether another page follows (no total is computed). */
const pageEnvelope = (item: SchemaObject, description?: string) =>
  objectOf(
    {
      items: listOf(item),
      hasMore: note(flag, "True when more rows follow this page."),
    },
    [],
    description,
  );

/** What every idempotent command returns, including when a retry replays the first result. */
const createdId = (what: string, description: string) =>
  objectOf({ id: note(uuidSchema, `Id of the ${what}.`) }, [], description);

const stockKey = {
  variantId: uuidSchema,
  sku: skuText,
  locationId: uuidSchema,
  locationName,
};
const balance = objectOf({
  ...stockKey,
  onHand: note(units, "Units physically held at the location."),
  reserved: note(units, "Units held for open orders."),
  unavailable: note(
    units,
    "Units on hand that cannot be sold, such as damaged stock.",
  ),
  available: note(
    units,
    "Units that can be sold: on hand − reserved − unavailable.",
  ),
  reorderThreshold: nullable(units, "Reorder point; null when none is set."),
  lowStock: note(
    flag,
    "True when available is at or below the reorder threshold.",
  ),
});
const movement = objectOf({
  id: uuidSchema,
  type: {
    type: "string",
    enum: [
      "OPENING",
      "ADJUSTMENT",
      "RECEIPT",
      "RECEIPT_DAMAGED",
      "TRANSFER_OUT",
      "TRANSFER_IN",
      "COUNT",
      "SALE",
      "RETURN",
      "RETURN_DAMAGED",
      "MATERIAL",
    ],
  },
  ...stockKey,
  quantityDelta: note(units, "Signed change to units on hand."),
  unavailableDelta: note(
    units,
    "Signed change to unavailable units: equal to `quantityDelta` for damaged receipts, damaged returns and unavailable-bucket adjustments, otherwise 0.",
  ),
  reason: text,
  actorId: nullable(
    uuidSchema,
    "Staff member who posted it; null for system postings.",
  ),
  actorName: nullable(text),
  referenceId: note(uuidSchema, "Id of the source document."),
  referenceType: note(
    { type: "string", example: "GOODS_RECEIPT" },
    "Kind of source document, such as a goods receipt, stock transfer, stock count or order.",
  ),
  source: nullable(
    { type: "string", example: "Nairobi Hair Supplies · DN-1042" },
    "Readable description of the source document, resolved only inside the caller's branch; null when it cannot be shown.",
  ),
  createdAt: timestampSchema,
});
const reconciledBalance = objectOf({
  ...stockKey,
  onHand: note(units, "On hand according to the stored balance."),
  reserved: note(units, "Reserved according to the stored balance."),
  unavailable: note(units, "Unavailable according to the stored balance."),
  ledgerOnHand: note(units, "On hand recomputed by summing every movement."),
  activeReserved: note(
    units,
    "Units held by reservations that are still active.",
  ),
  ledgerUnavailable: note(
    units,
    "Unavailable units recomputed from the movements.",
  ),
  missingBalance: note(
    flag,
    "True when movements or reservations exist but there is no stored balance row.",
  ),
  matches: note(
    flag,
    "True when the stored balance agrees with the ledger on all three figures.",
  ),
});
const supplierChoice = objectOf({
  id: note(uuidSchema, "Supplier id."),
  name: { type: "string", example: "Nairobi Hair Supplies" },
});
const deliveryFields = {
  supplierId: uuidSchema,
  supplier: objectOf({ name: text }),
  locationId: uuidSchema,
  location: objectOf({ name: locationName }),
};
const receiptOrder = objectOf({
  id: note(uuidSchema, "Purchase order id for the goods receipt."),
  ...deliveryFields,
  lines: listOf(
    objectOf({
      variantId: uuidSchema,
      variant: objectOf({ sku: skuText }),
      outstanding: note(
        units,
        "Units still due, including previous shortages.",
      ),
    }),
  ),
});
const documentFields = {
  ...deliveryFields,
  actor: objectOf({ name: text }),
  createdAt: timestampSchema,
};
const receipt = objectOf({
  id: uuidSchema,
  ...documentFields,
  actorId: uuidSchema,
  purchaseOrderId: nullable(
    uuidSchema,
    "Purchase order this delivery was matched to, if any.",
  ),
  deliveryReference: note(text, "Supplier's delivery note or reference."),
  lines: listOf(
    objectOf({
      variantId: uuidSchema,
      variant: objectOf({ sku: skuText }),
      accepted: note(units, "Units added to sellable stock."),
      damaged: note(
        units,
        "Units received damaged and quarantined as unavailable.",
      ),
      short: note(
        units,
        "Units expected but not delivered; no stock is added.",
      ),
    }),
  ),
});
const purchaseOrderView = objectOf({
  id: uuidSchema,
  ...documentFields,
  currency: { type: "string", example: "KES" },
  status: { type: "string", enum: ["OPEN", "PARTIALLY_RECEIVED", "RECEIVED"] },
  lines: listOf(
    objectOf(
      {
        variantId: uuidSchema,
        variant: objectOf({ sku: skuText }),
        quantity: note(units, "Units ordered."),
        receivedQuantity: note(
          units,
          "Units delivered (accepted or damaged) so far.",
        ),
        unitCost: nullable(
          moneySchema,
          "Agreed unit cost. Only present for callers with `cost.read`; null when no cost was recorded.",
        ),
      },
      ["unitCost"],
    ),
  ),
});

const pagingNotes = {
  limit: "Maximum rows to return.",
  offset: "Rows to skip.",
};
const stockNotes = {
  ...pagingNotes,
  q: "Case-insensitive text matched within the SKU.",
  variantId: "Only this product variant.",
  locationId: "Only this location.",
};
const documentNotes = {
  ...stockNotes,
  q: "Case-insensitive text matched within a line's SKU. Only the matching lines are returned.",
  variantId: "Only documents with a line for this product variant.",
  locationId: "Only documents for this location.",
  supplier: "Case-insensitive text matched within the supplier name.",
};
const costForbidden: [number, string] = [
  403,
  "The caller lacks a required permission, has no branch, or supplied a `unitCost` without the `cost.read` permission.",
];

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

@ApiTags("Inventory")
@Controller("admin/inventory")
export class InventoryController {
  constructor(@Inject(Db) private readonly db: Db) {}

  @Endpoint("List stock balances", {
    description:
      "Stock levels per product variant and location for the caller's branch, ordered by location then variant. `available` is on hand minus reserved minus unavailable; `lowStock` flags balances at or below their reorder threshold. Use `lowStock=true` to return only those. Results are offset-paged: `hasMore` says whether another page follows.",
    query: balancePageInput,
    queryNotes: {
      ...stockNotes,
      lowStock:
        "`true` returns only balances at or below their reorder threshold.",
    },
    response: pageEnvelope(balance),
    errors: [400],
  })
  @Get()
  @Requires("inventory.read")
  async list(@Actor() actor: StockStaff, @Query() query: unknown) {
    return balances(
      this.db,
      staffBranch(actor),
      parse(balancePageInput, query),
    );
  }

  @Endpoint("Set a reorder threshold", {
    description:
      "Sets or clears the reorder point of one variant at one location in the caller's branch. The caller must send the threshold they last saw as `expectedThreshold`; if someone changed it meanwhile the request is rejected, so concurrent edits are never overwritten silently. Send `null` for either value to mean no threshold. Stock quantities do not change. Idempotent: retrying with the same key returns the original result.",
    body: thresholdInput,
    bodyDescription:
      "`expectedThreshold` is the current reorder threshold the caller is replacing (`null` when none is set); `reorderThreshold` is the new one (`null` clears it).",
    headers: [commandHeader],
    response: createdId(
      "inventory balance whose threshold was set",
      "Identifies the stock balance that was updated.",
    ),
    ok: "The threshold was set (or this is a replay of an earlier identical request).",
    errors: [
      [400, "The body or the Idempotency-Key header is invalid."],
      [404, "The location is not an active location of the caller's branch."],
      [
        409,
        "The variant has no stock balance at the location, the expected threshold is out of date, or the key was reused with a different payload.",
      ],
    ],
  })
  @Post("thresholds")
  @Requires("inventory.adjust")
  threshold(
    @Actor() actor: StockStaff,
    @Body() raw: unknown,
    @Headers("idempotency-key") key?: string,
  ) {
    const input = parse(thresholdInput, raw);
    return command(this.db, actor, "inventory.threshold", key, input, (tx) =>
      setThreshold(tx, actor, input),
    );
  }

  @Endpoint("Search variants to stock", {
    description:
      "Product variants for pickers on stock forms: variants of products that are not archived, plus any variant already stocked in the caller's branch. The label is the product name and SKU. Ordered by SKU.",
    query: searchPageInput,
    queryNotes: {
      ...pagingNotes,
      q: "Case-insensitive text matched within the SKU or the product name.",
    },
    response: pageEnvelope(
      objectOf({
        id: note(uuidSchema, "Variant id."),
        name: { type: "string", example: "Body wave bundle · WIG-BODYWAVE-18" },
      }),
    ),
    errors: [400],
  })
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

  @Endpoint("List stock locations", {
    description:
      "Active stock locations of the caller's branch, by name. Unlike most registers this list has no `hasMore` flag; page with `offset` and `limit` until fewer rows than `limit` come back.",
    query: pageInput,
    queryNotes: pagingNotes,
    response: objectOf({
      items: listOf(
        objectOf({
          id: uuidSchema,
          name: locationName,
          branchId: uuidSchema,
        }),
      ),
    }),
    errors: [400],
  })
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

  @Endpoint("List stock movements", {
    description:
      "The stock ledger for the caller's branch, newest first. Every change to stock is one signed movement with its reason, the staff member who posted it and a readable description of its source (receipt, transfer, count, order or job). Source documents themselves, with their prices or customer details, are never exposed.",
    query: stockPageInput,
    queryNotes: stockNotes,
    response: pageEnvelope(movement),
    errors: [400],
  })
  @Get("movements")
  @Requires("inventory.read")
  async movements(@Actor() actor: StockStaff, @Query() query: unknown) {
    return movements(this.db, staffBranch(actor), parse(stockPageInput, query));
  }

  @Endpoint("Reconcile stock balances with the ledger", {
    description:
      "Compares each stored balance in the caller's branch with the totals recomputed from the stock movements and active reservations, read from one consistent snapshot. Variant and location pairs that appear only in movements or reservations are reported with `missingBalance`. A row whose `matches` is false needs investigation. Read-only; it never corrects stock.",
    query: stockPageInput,
    queryNotes: stockNotes,
    response: pageEnvelope(reconciledBalance),
    errors: [400],
  })
  @Get("reconciliation")
  @Requires("inventory.read")
  reconcile(@Actor() actor: StockStaff, @Query() query: unknown) {
    return reconciliation(
      this.db,
      staffBranch(actor),
      parse(stockPageInput, query),
    );
  }

  @Endpoint("Adjust stock", {
    description:
      "Posts one signed manual correction (an ADJUSTMENT movement) for a variant at a location in the caller's branch: a positive `quantityDelta` adds units, a negative one removes them, and a reason is mandatory. With `bucket` set to `UNAVAILABLE` the change is booked against unavailable (quarantined) stock instead, so sellable stock is unchanged. The adjustment is rejected if it would make sellable or unavailable stock negative. Idempotent: retrying with the same key returns the original result.",
    body: adjustmentInput,
    bodyDescription:
      "`quantityDelta` must not be 0. `bucket` defaults to `AVAILABLE`.",
    headers: [commandHeader],
    response: createdId(
      "stock movement that was posted",
      "Identifies the ADJUSTMENT movement in the ledger.",
    ),
    ok: "The adjustment was posted (or this is a replay of an earlier identical request).",
    errors: [
      [400, "The body or the Idempotency-Key header is invalid."],
      [
        404,
        "The location is not an active location of the caller's branch, or the variant does not exist.",
      ],
      [
        409,
        "There is not enough stock, the quantity limit would be exceeded, stock changed concurrently, or the key was reused with a different payload.",
      ],
    ],
  })
  @Post("adjustments")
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

  @Endpoint("Record a stock count", {
    description:
      "Records a physical count of up to 50 variants at one location in the caller's branch. Each line carries the on-hand figure the counter saw (`expectedOnHand`) and the figure they counted (`countedOnHand`). For every line whose counted figure differs from the current balance a COUNT movement for the difference is posted. If the balance no longer equals `expectedOnHand` the whole count is rejected and must be repeated, so a count never overwrites stock that moved while counting. Idempotent: retrying with the same key returns the original result.",
    body: countInput,
    bodyDescription:
      "Each variant may appear in only one line. `expectedOnHand` is the on-hand figure the counter saw before counting.",
    headers: [commandHeader],
    response: createdId(
      "stock count that was recorded",
      "Identifies the stock count document.",
    ),
    ok: "The count was recorded (or this is a replay of an earlier identical request).",
    errors: [
      [400, "The body or the Idempotency-Key header is invalid."],
      [
        404,
        "The location is not an active location of the caller's branch, or a variant does not exist.",
      ],
      [
        409,
        "Stock changed since the count (`expectedOnHand` is out of date), the quantity limit would be exceeded, or the key was reused with a different payload.",
      ],
    ],
  })
  @Post("counts")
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

  @Endpoint("Transfer stock between locations", {
    description:
      "Moves units of one variant from one location to another within the caller's branch. Both locations must be active and different. A TRANSFER_OUT movement leaves the source and a TRANSFER_IN movement arrives at the destination in the same transaction. Rejected if the source has too little sellable stock. Idempotent: retrying with the same key returns the original result.",
    body: transferInput,
    bodyDescription:
      "`fromLocationId` and `toLocationId` must be different locations.",
    headers: [commandHeader],
    response: createdId(
      "stock transfer that was recorded",
      "Identifies the stock transfer document.",
    ),
    ok: "The transfer was posted (or this is a replay of an earlier identical request).",
    errors: [
      [400, "The body or the Idempotency-Key header is invalid."],
      [
        404,
        "A location is not an active location of the caller's branch, or the variant does not exist.",
      ],
      [
        409,
        "The source location has insufficient stock, stock changed concurrently, or the key was reused with a different payload.",
      ],
    ],
  })
  @Post("transfers")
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

  @Endpoint("Receive goods", {
    description:
      "Records a supplier delivery of up to 50 variants into a location of the caller's branch, optionally against a purchase order. Per line, `accepted` units are added to sellable stock (RECEIPT movement), `damaged` units are added and quarantined as unavailable (RECEIPT_DAMAGED movement) and `short` units are recorded as not delivered (no stock is added). When a purchase order is given it must match the supplier and location, every line must be on the order, and `accepted + damaged + short` must not exceed the line's outstanding quantity; the order's received quantities are updated and its status becomes PARTIALLY_RECEIVED or RECEIVED. The delivery reference must be unique for the supplier. Supplying a `unitCost` requires `cost.read`. Idempotent: retrying with the same key returns the original result.",
    body: receiptInput,
    bodyDescription:
      "Each variant may appear in only one line, and every line must accept, damage or short at least one unit. `unitCost` is a decimal string with up to two places and needs `cost.read`.",
    headers: [commandHeader],
    response: createdId(
      "goods receipt that was recorded",
      "Identifies the goods receipt document.",
    ),
    ok: "The goods were received (or this is a replay of an earlier identical request).",
    errors: [
      [400, "The body or the Idempotency-Key header is invalid."],
      costForbidden,
      [
        404,
        "The location or supplier is not in the caller's branch, or no purchase order matches the supplier and location.",
      ],
      [
        409,
        "The delivery reference was already recorded for the supplier, the purchase order is already received or the delivery exceeds its outstanding lines, the quantity limit would be exceeded, or the key was reused with a different payload.",
      ],
    ],
  })
  @Post("receipts")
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

  @Endpoint("Search suppliers to receive from", {
    description:
      "Suppliers of the caller's branch for the goods-receipt form, by name. Same list as the procurement supplier register, available to staff who can receive stock but not manage procurement.",
    query: searchPageInput,
    queryNotes: {
      ...pagingNotes,
      q: "Case-insensitive text matched within the supplier name.",
    },
    response: pageEnvelope(supplierChoice),
    errors: [400],
  })
  @Get("receipt-suppliers")
  @Requires("inventory.receive")
  receiptSuppliers(@Actor() actor: StockStaff, @Query() query: unknown) {
    return supplierChoices(this.db, actor, query);
  }

  @Endpoint("Find purchase orders for receiving", {
    description:
      "Open and partially received orders for active locations and suppliers of the caller's branch, newest first. Only matching outstanding lines are included, without costs. The receipt command rechecks the order and quantities when posting.",
    query: documentPageInput,
    queryNotes: documentNotes,
    response: pageEnvelope(receiptOrder),
    errors: [400],
  })
  @Get("receipt-orders")
  @Requires("inventory.receive")
  async receiptOrders(
    @Actor() actor: StockStaff,
    @Query() query: unknown,
  ): Promise<RegisterPage<ReceiptOrder>> {
    const { limit, line, where, ...page } = documentPage(actor, query);
    // Filter before paging, including when only a different SKU is still due.
    const due = {
      ...line,
      receivedQuantity: { lt: this.db.purchaseOrderLine.fields.quantity },
    };
    const orders = await this.db.purchaseOrder.findMany({
      ...page,
      where: {
        ...where,
        location: { ...where.location, active: true },
        status: { in: ["OPEN", "PARTIALLY_RECEIVED"] },
        lines: { some: due },
      },
      select: {
        id: true,
        locationId: true,
        location: names.location,
        supplierId: true,
        supplier: names.supplier,
        lines: {
          where: due,
          orderBy: { variantId: "asc" },
          take: 50,
          select: {
            variantId: true,
            variant: { select: { sku: true } },
            quantity: true,
            receivedQuantity: true,
          },
        },
      },
    });
    return pageOf(
      orders.map(({ lines, ...order }) => ({
        ...order,
        lines: lines.map(({ quantity, receivedQuantity, ...item }) => ({
          ...item,
          outstanding: quantity - receivedQuantity,
        })),
      })),
      limit,
    );
  }

  @Endpoint("List goods receipts", {
    description:
      "Goods receipts for locations in the caller's branch, newest first, with the quantities accepted, damaged and short per line. Filters on the line (`q`, `variantId`) also limit which lines are returned for each receipt.",
    query: documentPageInput,
    queryNotes: documentNotes,
    response: pageEnvelope(receipt),
    errors: [400],
  })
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

@ApiTags("Procurement")
@Controller("admin/procurement")
export class ProcurementController {
  constructor(@Inject(Db) private readonly db: Db) {}

  @Endpoint("List suppliers", {
    description:
      "Suppliers of the caller's branch, by name. Results are offset-paged: `hasMore` says whether another page follows.",
    query: searchPageInput,
    queryNotes: {
      ...pagingNotes,
      q: "Case-insensitive text matched within the supplier name.",
    },
    response: pageEnvelope(supplierChoice),
    errors: [400],
  })
  @Get("suppliers")
  @Requires("procurement.manage")
  suppliers(@Actor() actor: StockStaff, @Query() query: unknown) {
    return supplierChoices(this.db, actor, query);
  }

  @Endpoint("Create a supplier", {
    description:
      "Adds a supplier to the caller's branch. Supplier names are unique within a branch. Idempotent: retrying with the same key returns the original result.",
    body: supplierInput,
    headers: [commandHeader],
    response: createdId(
      "supplier that was created",
      "Identifies the new supplier.",
    ),
    ok: "The supplier was created (or this is a replay of an earlier identical request).",
    errors: [
      [400, "The body or the Idempotency-Key header is invalid."],
      [
        409,
        "A supplier with this name already exists in the branch, or the key was reused with a different payload.",
      ],
    ],
  })
  @Post("suppliers")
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

  @Endpoint("List purchase orders", {
    description:
      "Purchase orders for locations in the caller's branch, newest first, with each line's ordered and received quantities. Unit costs appear on the lines only for callers with `cost.read`; for everyone else the `unitCost` property is omitted. Filters on the line (`q`, `variantId`) also limit which lines are returned for each order.",
    query: documentPageInput,
    queryNotes: documentNotes,
    response: pageEnvelope(purchaseOrderView),
    errors: [400],
  })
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

  @Endpoint("Create a purchase order", {
    description:
      "Raises an OPEN purchase order of up to 50 variants with a supplier of the caller's branch for delivery to one of its locations. Stock is not changed until goods are received against the order. Supplying a `unitCost` on any line requires `cost.read`; costs are optional. Idempotent: retrying with the same key returns the original result.",
    body: orderInput,
    bodyDescription:
      "Each variant may appear in only one line. `unitCost` is a decimal string with up to two places and needs `cost.read`.",
    headers: [commandHeader],
    response: createdId(
      "purchase order that was created",
      "Identifies the new purchase order.",
    ),
    ok: "The purchase order was created (or this is a replay of an earlier identical request).",
    errors: [
      [400, "The body or the Idempotency-Key header is invalid."],
      costForbidden,
      [
        404,
        "The location or supplier is not in the caller's branch, or a variant does not exist.",
      ],
      [409, "The key was reused with a different payload."],
    ],
  })
  @Post("purchase-orders")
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

  @Endpoint("Show purchase order costs", {
    description:
      "The agreed unit cost of each line of one purchase order in the caller's branch. Costs are kept off the order list and are only available with `cost.read`.",
    params: { id: uuidParam("Purchase order id.") },
    response: objectOf({
      id: note(uuidSchema, "Purchase order id."),
      currency: { type: "string", example: "KES" },
      lines: listOf(
        objectOf({
          variantId: uuidSchema,
          unitCost: nullable(moneySchema, "Null when no cost was recorded."),
        }),
      ),
    }),
    errors: [
      [400, "The purchase order id is not a UUID."],
      [404, "Purchase order not found in the caller's branch."],
    ],
  })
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

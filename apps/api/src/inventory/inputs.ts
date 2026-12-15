import { BadRequestException } from "@nestjs/common";
import { z } from "zod";

export const identifier = z
  .string()
  .regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i)
  .transform((s) => s.toLowerCase());
export const commandKey = z.uuid().toLowerCase();
const units = z.number().int().min(0).max(1_000_000);
const quantity = units.min(1);
const reason = z.string().trim().min(1).max(500);
const cost = z
  .string()
  .regex(/^(0|[1-9]\d{0,11})(\.\d{1,2})?$/)
  .optional();
const lines = <T extends z.ZodType<{ variantId: string }>>(row: T) =>
  z
    .array(row)
    .min(1)
    .max(50)
    .refine(
      (a) => new Set(a.map((x) => x.variantId)).size === a.length,
      "Duplicate SKU",
    );

export const adjustmentInput = z
  .object({
    variantId: identifier,
    locationId: identifier,
    bucket: z.enum(["AVAILABLE", "UNAVAILABLE"]).optional(),
    quantityDelta: z
      .number()
      .int()
      .min(-1_000_000)
      .max(1_000_000)
      .refine((n) => n !== 0),
    reason,
  })
  .strict();
export const transferInput = z
  .object({
    variantId: identifier,
    fromLocationId: identifier,
    toLocationId: identifier,
    quantity,
    reason,
  })
  .strict()
  .refine(
    (x) => x.fromLocationId !== x.toLocationId,
    "Distinct locations required",
  );
export const countInput = z
  .object({
    locationId: identifier,
    reason,
    lines: lines(
      z
        .object({
          variantId: identifier,
          expectedOnHand: z.number().int().min(0).max(2_147_483_647),
          countedOnHand: z.number().int().min(0).max(2_147_483_647),
        })
        .strict(),
    ),
  })
  .strict();
export const supplierInput = z
  .object({ name: z.string().trim().min(1).max(160) })
  .strict();
export const orderInput = z
  .object({
    supplierId: identifier,
    locationId: identifier,
    lines: lines(
      z.object({ variantId: identifier, quantity, unitCost: cost }).strict(),
    ),
  })
  .strict();
export const receiptInput = z
  .object({
    supplierId: identifier,
    locationId: identifier,
    purchaseOrderId: identifier.optional(),
    deliveryReference: z.string().trim().min(1).max(120),
    lines: lines(
      z
        .object({
          variantId: identifier,
          accepted: units,
          damaged: units,
          short: units,
          unitCost: cost,
        })
        .strict()
        .refine(
          (x) => x.accepted + x.damaged + x.short > 0,
          "Receipt line cannot be empty",
        ),
    ),
  })
  .strict();

const page = {
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
};
export const pageInput = z.object(page).strict();
const search = z.string().trim().max(120).optional();
export const searchPageInput = pageInput.extend({ q: search });
export const stockPageInput = searchPageInput.extend({
  variantId: identifier.optional(),
  locationId: identifier.optional(),
});
export const documentPageInput = stockPageInput.extend({ supplier: search });
export const balancePageInput = stockPageInput.extend({
  lowStock: z.enum(["true", "false"]).optional(),
});
export const thresholdInput = z.strictObject({
  variantId: identifier,
  locationId: identifier,
  expectedThreshold: units.nullable(),
  reorderThreshold: units.nullable(),
  reason,
});

export function parse<T extends z.ZodTypeAny>(
  schema: T,
  raw: unknown,
  message = "Invalid inventory request",
): z.infer<T> {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new BadRequestException(message);
  return parsed.data;
}

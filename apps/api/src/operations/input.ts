import { BadRequestException } from "@nestjs/common";
import { z } from "zod";
import { canonicalPhone, manualChannels } from "@hair/shared";

export const text = (length: number) => z.string().trim().min(1).max(length);
export const uuid = z.string().uuid();
export const money = z.string().regex(/^(0|[1-9]\d{0,11})(\.\d{1,2})?$/);
export const currency = z.literal("KES");
const quantity = z.number().int().min(1).max(10000);
const phone = text(35).transform((value, ctx) => {
  const normal = canonicalPhone(value);
  if (normal) return normal;
  ctx.addIssue({ code: "custom", message: "Enter a valid phone number" });
  return z.NEVER;
});
export const contact = z
  .object({
    name: text(120),
    phone,
    email: z.string().trim().email().max(254).optional(),
  })
  .strict();
export const spec = z
  .object({
    style: text(120).optional(),
    hairType: text(120).optional(),
    length: text(80).optional(),
    texture: text(80).optional(),
    color: text(80).optional(),
    cap: text(120).optional(),
    lace: text(120).optional(),
  })
  .strict();
export function isManualChannel(
  value: unknown,
): value is keyof typeof manualChannels {
  return typeof value === "string" && Object.hasOwn(manualChannels, value);
}
export const openConversation = contact
  .extend({
    channel: z.custom<keyof typeof manualChannels>(isManualChannel),
  })
  .strict();
export const linkContact = contact
  .extend({ verificationMethod: z.literal("IN_PERSON"), evidence: text(160) })
  .strict();
export const serviceRequest = z
  .object({
    name: text(120),
    phone,
    description: text(1500),
    serviceTypeId: uuid,
    branchId: uuid,
    specification: spec.optional(),
  })
  .strict();
export const intake = z
  .object({
    requestId: uuid.optional(),
    verifiedPhone: phone.optional(),
    customerId: uuid.optional(),
    serviceTypeId: uuid.optional(),
    itemDescription: text(500),
    conditionOnIntake: text(1000),
    accessories: z.array(text(100)).max(30),
    instructions: text(1500),
    collectorName: text(120),
    dueAt: z.string().datetime({ offset: true }).optional(),
    priority: z.enum(["NORMAL", "HIGH"]).default("NORMAL"),
    specification: spec.optional(),
  })
  .strict()
  .refine(
    (v) =>
      v.requestId
        ? !v.customerId && !v.serviceTypeId && !!v.verifiedPhone
        : !!v.customerId && !!v.serviceTypeId && !v.verifiedPhone,
    "Provide a request or a customer and service type",
  );
export const newType = z
  .object({
    name: text(100),
    kind: z.enum(["SERVICE", "CUSTOM", "CUSTOM_WIG"]),
    indicativePrice: money.optional(),
    currency: currency.default("KES"),
  })
  .strict();
export const quote = z
  .object({
    scope: text(1500),
    specification: spec.optional(),
    // The revision the author was looking at. A newer one means their entries may overwrite a change.
    basedOnRevision: z.number().int().min(0).max(1000000).optional(),
    dueAt: z.string().datetime({ offset: true }).optional(),
    lines: z
      .array(
        z
          .object({ description: text(300), quantity, unitPrice: money })
          .strict(),
      )
      .min(1)
      .max(50),
    currency,
    deposit: money.default("0.00"),
  })
  .strict();
const jobStatus = z.enum([
  "RECEIVED",
  "ASSESSMENT",
  "AWAITING_CUSTOMER_APPROVAL",
  "APPROVED",
  "IN_PROGRESS",
  "QUALITY_CHECK",
  "READY_FOR_COLLECTION",
  "COMPLETED",
  "ON_HOLD",
  "CANCELLED",
]);
export const statusChange = z
  .object({ status: jobStatus, reason: text(500).optional() })
  .strict();
export const decision = z
  .object({ quoteId: uuid, decision: z.enum(["APPROVED", "DECLINED"]) })
  .strict();
export const assignment = z.object({ userId: uuid }).strict();
export const material = z
  .object({ variantId: uuid, locationId: uuid, quantity, reference: text(80) })
  .strict();
export const qc = z.object({ passed: z.boolean(), notes: text(500) }).strict();
export const settlement = z
  .object({ amount: money, currency, reference: text(80) })
  .strict();
export const handover = z
  .object({
    collectorName: text(120),
    verificationMethod: z.literal("IN_PERSON"),
    acknowledgement: text(300),
    receiptToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  })
  .strict();
export const custody = z
  .object({ from: text(120), to: text(120), reason: text(300) })
  .strict();
export const appointment = z
  .object({
    startsAt: z.string().datetime({ offset: true }),
    purpose: text(120),
  })
  .strict();
export const address = z
  .object({ label: text(80), address: text(500) })
  .strict();
export const consent = z
  .object({
    channel: z.enum(["WHATSAPP", "EMAIL", "SMS", "PHOTO"]),
    purpose: z.enum(["TRANSACTIONAL", "MARKETING", "INTAKE"]),
    granted: z.boolean(),
    evidence: text(300),
  })
  .strict()
  .refine(
    (v) => (v.channel === "PHOTO") === (v.purpose === "INTAKE"),
    "Invalid channel/purpose",
  );
export const priceList = z
  .object({ priceListId: uuid, minimumUnits: quantity })
  .strict();
export const editType = z
  .object({
    name: text(100).optional(),
    active: z.boolean().optional(),
    indicativePrice: money.nullable().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "A change is required");
export const basePriceList = z
  .object({
    name: text(100),
    currency,
    items: z
      .array(
        z
          .object({
            variantId: uuid,
            // Trade selection and checkout both reject non-positive prices, so a zero line is never accepted.
            price: money.refine(
              (v) => /[1-9]/.test(v),
              "Price must be positive",
            ),
            minimumQuantity: quantity,
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict()
  .refine(
    (v) => new Set(v.items.map((i) => i.variantId)).size === v.items.length,
    "Duplicate variant",
  );
export const account = z
  .object({ customerId: uuid, priceListId: uuid, businessName: text(120) })
  .strict();
export const accountStatus = z
  .object({ status: z.enum(["APPROVED", "SUSPENDED"]) })
  .strict();
export const message = z.object({ text: text(1000) }).strict();
// Staff may pick the order from a search or type its HI- reference; exactly one identifies it.
export const orderLink = z
  .object({
    orderId: uuid.optional(),
    orderNumber: z
      .string()
      .trim()
      .regex(/^HI-[0-9a-fA-F]{24}$/)
      .transform((value) => `HI-${value.slice(3).toLowerCase()}`)
      .optional(),
    campaign: text(80).optional(),
  })
  .strict()
  .refine(
    (v) => (v.orderId === undefined) !== (v.orderNumber === undefined),
    "Provide an order id or reference",
  );
export const template = z
  .object({
    code: z.string().regex(/^[A-Z][A-Z0-9_]{1,79}$/),
    channel: z.enum(["WHATSAPP", "EMAIL", "SMS"]),
    purpose: z.enum(["TRANSACTIONAL", "MARKETING"]),
  })
  .strict();
export const notification = z
  .object({ customerId: uuid, templateId: uuid, reference: text(80) })
  .strict();
export const pagination = z
  .object({
    offset: z.coerce.number().int().min(0).max(100000).default(0),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict();
export const noticeList = pagination.extend({
  status: z
    .enum(["QUEUED", "RETRY", "FAILED", "SUPPRESSED", "RECORDED_OFFLINE"])
    .optional(),
});
const search = z.string().trim().max(80).optional();
export const customerSearch = pagination.extend({ q: search });
export const recordSearch = pagination.extend({ q: search });
// A screen returning to the record it just saved names it by id, not by a name that may be shared.
export const tradeSearch = recordSearch.extend({ id: uuid.optional() });
export const requestQueue = pagination.extend({
  q: search,
  status: z.enum(["REQUESTED", "RECEIVED"]).optional(),
});
export const jobQueue = pagination.extend({
  q: search,
  // OPEN is every stage except COMPLETED and CANCELLED.
  status: z.union([jobStatus, z.literal("OPEN")]).optional(),
  // Workload views: both only ever match open jobs; undated jobs are never due or overdue.
  due: z.enum(["today", "overdue"]).optional(),
  assigned: z.literal("none").optional(),
});

export function parse<T extends z.ZodTypeAny>(
  schema: T,
  value: unknown,
): z.infer<T> {
  const result = schema.safeParse(value);
  if (!result.success) throw new BadRequestException("Invalid request fields");
  return result.data;
}

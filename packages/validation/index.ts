import { z } from "zod";
export const paymentClosing = z.strictObject({
  date: z.iso.date().regex(/^[1-9]/),
  page: z
    .string()
    .regex(/^[1-9]\d{0,3}$/)
    .optional(),
});
export const paymentLookup = z.strictObject({
  reference: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .regex(/^[A-Za-z0-9._-]+$/),
  page: z.number().int().min(1).max(9999).default(1),
});
export const branchAdminQuery = z.strictObject({
  q: z.string().trim().max(80).default(""),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(100),
});
export const simulatedWhatsAppEnquiry = z.strictObject({
  eventId: z.uuidv4().toLowerCase(),
  phone: z.string().trim().min(1).max(35),
  text: z
    .string()
    .trim()
    .min(1)
    .max(1000)
    .refine((v) => !v.includes("\0")),
});
export const slug = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(100);
export const money = z.string().regex(/^(0|[1-9]\d{0,11})(\.\d{1,2})?$/);
const counterAmount = money.max(15);
const discountReason = z.string().trim().min(1).max(240);
export const cashTender = z.strictObject({
  method: z.literal("CASH"),
  amount: counterAmount,
});
export const counterBasket = z
  .strictObject({
    customerId: z.uuid().optional(),
    locationId: z.uuid().optional(),
    channel: z.enum(["POS", "TRADE"]).default("POS"),
    items: z
      .array(
        z.strictObject({
          variantId: z.uuid(),
          quantity: z.int().min(1).max(1000),
        }),
      )
      .min(1)
      .max(50),
    tender: cashTender.optional(),
    discount: z
      .strictObject({
        amount: counterAmount,
        reason: discountReason.optional(),
      })
      .optional(),
  })
  .refine(
    (b) => new Set(b.items.map((i) => i.variantId)).size === b.items.length,
    "Duplicate variant",
  )
  .refine(
    (b) => b.channel !== "TRADE" || !!b.customerId,
    "Trade customer required",
  );
export const counterSale = counterBasket.safeExtend({
  tender: cashTender,
  discount: z
    .strictObject({ amount: counterAmount, reason: discountReason })
    .optional(),
  expectedPricing: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
});
export const variantAttributes = z
  .record(z.string().trim().min(1).max(60), z.string().trim().min(1).max(100))
  .refine((v) => Object.keys(v).length <= 24);
export const lineSelection = z.object({
  name: z.string().min(1).max(160),
  attributes: variantAttributes,
  thumbnail: z
    .object({ url: z.string().max(2048), alt: z.string().max(160) })
    .nullable(),
});
export const login = z.strictObject({
  email: z
    .email()
    .max(254)
    .transform((v) => v.trim().toLowerCase()),
  password: z.string().min(1).max(256),
  otp: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
});

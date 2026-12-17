import { BadRequestException } from "@nestjs/common";
import { z } from "zod";
import {
  campaignLandingPages,
  canonicalPhone,
  isReferralDomain,
} from "@hair/shared";
import {
  cashTender as tender,
  counterBasket as saleQuote,
  counterSale as sale,
} from "@hair/validation";
import { moneyPattern } from "./rules";
export { tender, saleQuote, sale };

export function read<S extends z.ZodTypeAny>(
  schema: S,
  input: unknown,
): z.infer<S> {
  const parsed = schema.safeParse(input);
  if (!parsed.success)
    throw new BadRequestException("Invalid commerce request");
  return parsed.data;
}
export const uuid = z.string().uuid();
export const orderNumber = z.string().regex(/^HI-[0-9a-f]{24}$/);
const text = (size: number) => z.string().trim().min(1).max(size);
const amount = z.string().max(15).regex(moneyPattern);
const quantity = z.number().int().min(1).max(1000);
const phone = text(40).transform((value, ctx) => {
  const phone = canonicalPhone(value);
  if (phone) return phone;
  ctx.addIssue({ code: "custom", message: "Invalid contact phone" });
  return z.NEVER;
});
export const empty = z.object({}).strict();
export const cartItem = z
  .object({ variantId: uuid, quantity: z.number().int().min(0).max(1000) })
  .strict();
export const cartAddition = z.object({ variantId: uuid, quantity }).strict();
/** `quantity` is the line quantity the shopper saw; a different current quantity is a conflict. */
export const cartOptionChange = z
  .object({ variantId: uuid, quantity, toVariantId: uuid })
  .strict();
export const checkout = z
  .object({
    cartId: uuid,
    reviewKey: z.string().regex(/^[0-9a-f]{64}$/),
    customer: z.object({ name: text(120), phone }).strict(),
    fulfilment: z.discriminatedUnion("method", [
      z.object({ method: z.literal("PICKUP") }).strict(),
      z.object({ method: z.literal("DELIVERY"), address: text(360) }).strict(),
    ]),
    paymentMethod: z.literal("TEST"),
    attribution: z
      .object({
        source: tag().optional(),
        medium: tag().optional(),
        campaign: tag().optional(),
        content: tag().optional(),
        term: tag().optional(),
        landingPage: z.enum(campaignLandingPages).optional(),
        referralDomain: z.string().refine(isReferralDomain).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
function tag() {
  return text(80).refine(
    (value) =>
      !canonicalPhone(value) &&
      !Array.from(value).some(
        (c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127,
      ),
  );
}
export const initiation = z.object({ orderNumber }).strict();
export const tradeCheckout = checkout.omit({ customer: true });
export const accountCheckout = tradeCheckout.extend({
  accountKey: checkout.shape.reviewKey,
});
const version = checkout.shape.reviewKey;
export const buyerChange = z.union([
  z.strictObject({
    version,
    name: checkout.shape.customer.shape.name.regex(/^[^\p{Cc}]+$/u),
  }),
  z.strictObject({
    version,
    channel: z.enum(["SMS", "WHATSAPP", "EMAIL"]),
    granted: z.boolean(),
  }),
]);
export const orderAgain = z.strictObject({
  orderNumber,
  cartId: uuid.optional(),
});
export const buyerOrderPage = z.strictObject({
  offset: z.coerce.number().int().min(0).max(100000).default(0),
  limit: z.coerce.number().int().min(1).max(20).default(5),
});
export const callback = z
  .object({
    eventId: uuid,
    orderNumber,
    paymentId: uuid,
    attemptId: uuid,
    providerReference: text(80),
    amount: z.string().regex(/^(0|[1-9]\d{0,11})\.\d{2}$/),
    currency: z.string().regex(/^[A-Z]{3}$/),
    status: z.enum(["SUCCEEDED", "FAILED"]),
  })
  .strict();
export const advance = z
  .object({
    status: z.enum([
      "PROCESSING",
      "READY_FOR_PICKUP",
      "READY_FOR_DISPATCH",
      "SHIPPED",
      "COMPLETED",
      "CANCELLED",
    ]),
    reason: text(240).optional(),
  })
  .strict()
  .refine((x) => x.status !== "CANCELLED" || !!x.reason, "Reason required");
export const refund = z
  .object({
    amount,
    reason: text(240),
    returns: z
      .array(
        z
          .object({
            orderItemId: uuid,
            quantity,
            disposition: z.enum(["RESTOCK", "QUARANTINE", "DISCARD"]),
            condition: text(240),
          })
          .strict(),
      )
      .max(50)
      .default([]),
  })
  .strict()
  .refine(
    (x) =>
      new Set(x.returns.map((l) => l.orderItemId)).size === x.returns.length,
    "Duplicate return line",
  );
export const decision = z
  .object({ decision: z.enum(["APPROVED", "REJECTED"]), reason: text(240) })
  .strict();
export const list = z
  .object({
    reference: text(64).optional(),
    offset: z.coerce.number().int().min(0).max(100000).default(0),
    limit: z.coerce.number().int().min(1).max(100).default(30),
    status: z
      .enum([
        "PENDING_PAYMENT",
        "CONFIRMED",
        "PROCESSING",
        "READY_FOR_PICKUP",
        "READY_FOR_DISPATCH",
        "SHIPPED",
        "COMPLETED",
        "CANCELLED",
        "REFUNDED",
      ])
      .optional(),
  })
  .strict();
export const report = z
  .object({
    from: z.string().datetime({ offset: true }).optional(),
    to: z.string().datetime({ offset: true }).optional(),
  })
  .strict();
export type SaleInput = z.infer<typeof sale>;
export type SaleQuoteInput = z.infer<typeof saleQuote>;
export type CheckoutInput = z.infer<typeof checkout>;
export type RefundInput = z.infer<typeof refund>;
export type DecisionInput = z.infer<typeof decision>;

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

import type { CommerceLine } from "./index";

/** Units sellable now at the active pilot location: on hand − reserved − unavailable. Never part of a review key. */
export interface CartStockLine {
  variantId: string;
  available: number;
}

/** Returned only to the authenticated buyer for their own account terms. */
export type TradeLineIssue = Pick<
  CommerceLine,
  "variantId" | "sku" | "selection" | "quantity"
> &
  (
    | { reason: "BELOW_MINIMUM"; minimum: number; unitPrice: string }
    | { reason: "NO_TRADE_PRICE" }
  );

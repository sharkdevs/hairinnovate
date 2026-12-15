export interface CounterBasket {
  locationId: string;
  customerId?: string;
  channel: "POS" | "TRADE";
  items: { variantId: string; quantity: number }[];
  discount?: { amount: string };
  tender?: { method: "CASH"; amount: string };
}
export interface CounterQuote {
  locationId: string;
  currency: string;
  items: {
    variantId: string;
    sku: string;
    quantity: number;
    unitPrice: string;
    lineTotal: string;
    available: number;
  }[];
  subtotal: string;
  discount: string;
  total: string;
  tender: string;
  balance: string;
  canSubmit: boolean;
  issue: string | null;
  pricingKey: string;
}

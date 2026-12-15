import type { CommerceLine } from "@hair/contracts";
import { readQueue, type Params } from "./queue";

export const orderStatuses = [
  "PENDING_PAYMENT",
  "CONFIRMED",
  "PROCESSING",
  "READY_FOR_PICKUP",
  "READY_FOR_DISPATCH",
  "SHIPPED",
  "COMPLETED",
  "CANCELLED",
  "REFUNDED",
] as const;
export type OrderFilters = {
  reference: string;
  status: string;
  offset: number;
};

// Unknown statuses mean all statuses, so a stale bookmark never becomes an API error.
export function readOrderFilters(params: Params): OrderFilters {
  const { q, status, offset } = readQueue(
    params,
    { q: "reference", status: "status", offset: "offset" },
    "",
    orderStatuses,
  );
  return { reference: q.slice(0, 64).trim(), status, offset };
}

export function orderQuery(filters: OrderFilters, offset = filters.offset) {
  const query = new URLSearchParams();
  if (filters.reference) query.set("reference", filters.reference);
  if (filters.status) query.set("status", filters.status);
  if (offset > 0) query.set("offset", String(offset));
  return query.toString();
}

export type Sale = {
  id: string;
  orderNumber: string;
  status: string;
  channel: string;
  paymentStatus: string;
  currency: string;
  paid: string;
  balance: string;
  total: string;
  refunded: string;
  createdAt: string;
};
export type RegisterSale = Sale & {
  receiptNumber: string | null;
  expiresAt: string | null;
};
export type Detail = Sale & {
  subtotal: string;
  discount: string;
  deliveryFee: string;
  tax: string | null;
  expiresAt: string | null;
  contactName?: string;
  contactPhone?: string;
  attribution?: {
    source?: string;
    medium?: string;
    campaign?: string;
    content?: string;
    term?: string;
    landingPage?: string;
    referralDomain?: string;
  } | null;
  fulfilment: { method: string; address?: string } | null;
  receipt: { receiptNumber: string } | null;
  items: (CommerceLine & { id: string })[];
  history: {
    id: string;
    toStatus: string;
    createdAt: string;
    reason: string | null;
  }[];
  payments: {
    id: string;
    method: string;
    status: string;
    captured: string;
    refunded: string;
    refunds: {
      id: string;
      status: string;
      requestedBy: string;
      amount: string;
      reason: string;
      returns: {
        id: string;
        orderItemId: string;
        quantity: number;
        condition: string;
        disposition: string;
      }[];
    }[];
  }[];
};

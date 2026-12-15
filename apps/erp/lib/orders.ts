import type { CommerceLine } from "@hair/contracts";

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
export type Detail = Sale & {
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

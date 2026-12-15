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
  attribution?: { source?: string; medium?: string; campaign?: string } | null;
  fulfilment: { method: string; address?: string } | null;
  receipt: { receiptNumber: string } | null;
  items: {
    id: string;
    sku: string;
    quantity: number;
    unitPrice: string;
    lineTotal: string;
  }[];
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
    }[];
  }[];
};

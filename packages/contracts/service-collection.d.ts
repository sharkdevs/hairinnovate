// The printable record of a completed service collection, as staff reprint it. Every field is an
// issued fact (approved revision, settlements, handover), so a reprint matches the first print.
export interface ServiceCollectionReceipt {
  jobNumber: string;
  itemDescription: string;
  currency: string;
  quote: {
    revision: number;
    scope: string;
    specification: Record<string, string> | null;
    approvedAt: string;
    lines: {
      description: string;
      quantity: number;
      unitPrice: string;
      lineTotal: string;
    }[];
    total: string;
  };
  payments: { amount: string; paidAt: string }[];
  paymentCount: number;
  paid: string;
  balance: string;
  collectedBy: string;
  collectedAt: string;
}

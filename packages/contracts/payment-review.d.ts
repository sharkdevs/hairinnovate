export interface ReviewedPayment {
  paymentId: string;
  method: string;
  status: string;
  currency: string;
  amount: string;
  captured: string;
  refunded: string;
  createdAt: string;
  order: {
    id: string;
    orderNumber: string;
    status: string;
    expiresAt: string | null;
    deadlinePassed: boolean;
  };
  attempts: {
    id: string;
    providerReference: string;
    status: string;
    createdAt: string;
    resolvedAt: string | null;
    /** When a verified, fully matching success arrived after expiry; it was rejected and settled nothing. */
    lateSuccessAt: string | null;
  }[];
  hasMoreAttempts: boolean;
}

export interface PaymentReview {
  date: string;
  rows: {
    method: string;
    currency: string;
    payments: number;
    refunds: number;
    captured: string;
    refunded: string;
    net: string;
  }[];
  unsettled: ReviewedPayment[];
  hasMore: boolean;
  /** Late-success exceptions received on `date` (Nairobi), newest first. */
  lateSuccesses: ReviewedPayment[];
  moreLateSuccesses: boolean;
}

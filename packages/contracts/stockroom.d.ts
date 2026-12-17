export type RegisterPage<T> = {
  items: T[];
  hasMore: boolean;
};

export type StockKey = {
  variantId: string;
  sku: string;
  locationId: string;
  locationName: string;
};
type Quantities = { onHand: number; reserved: number; unavailable: number };
export type Balance = StockKey &
  Quantities & {
    available: number;
    reorderThreshold: number | null;
    lowStock: boolean;
  };
export type ReconciledBalance = StockKey &
  Quantities & {
    ledgerOnHand: number;
    activeReserved: number;
    ledgerUnavailable: number;
    missingBalance: boolean;
    matches: boolean;
  };

export type Movement = StockKey & {
  id: string;
  type: string;
  quantityDelta: number;
  unavailableDelta: number;
  actorId: string | null;
  actorName: string | null;
  referenceId: string;
  referenceType: string;
  source: string | null;
  reason: string;
  createdAt: string;
};

type Document = {
  id: string;
  supplierId: string;
  supplier: { name: string };
  locationId: string;
  location: { name: string };
  actor: { name: string };
  createdAt: string;
};
type Line = { variantId: string; variant: { sku: string } };
export type GoodsReceipt = Document & {
  deliveryReference: string;
  purchaseOrderId: string | null;
  lines: (Line & { accepted: number; damaged: number; short: number })[];
};
export type ReceiptOrder = Pick<
  Document,
  "id" | "supplierId" | "supplier" | "locationId" | "location"
> & {
  lines: (Line & { outstanding: number })[];
};
export type PurchaseOrder = Document & {
  status: string;
  currency: string;
  lines: (Line & {
    quantity: number;
    receivedQuantity: number;
    unitCost?: string | null;
  })[];
};

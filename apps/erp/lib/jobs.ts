export type RequestRow = {
  id: string;
  reference: string;
  name: string;
  phone: string;
  description: string;
  status: string;
  specification: Record<string, string> | null;
  serviceTypeId: string;
};
export type Service = { id: string; name: string; kind: string };
export type Job = {
  id: string;
  jobNumber: string;
  status: string;
  itemDescription: string;
  instructions: string;
  dueAt: string | null;
  conditionOnIntake?: string;
  assignedTo?: string | null;
  collectorName?: string;
  amountPaid?: string;
  approvedTotal?: string | null;
  currency?: string;
  specification?: Record<string, string> | null;
  quotes?: {
    id?: string;
    scope: string;
    revision?: number;
    total?: string;
    currency?: string;
    approval: { decision: string } | null;
  }[];
  history?: {
    id: string;
    fromStatus: string | null;
    toStatus: string;
    reason: string;
    createdAt: string;
  }[];
  custody?: {
    id: string;
    from: string;
    to: string;
    reason: string;
    createdAt: string;
  }[];
  items?: { id: string; description: string; accessories: string[] }[];
  qualityChecks?: { id: string; passed: boolean; notes: string }[];
  materials?: {
    id: string;
    variantId: string;
    quantity: number;
    reference: string;
  }[];
  appointments?: { id: string; startsAt: string; purpose: string }[];
  settlements?: {
    id: string;
    reference: string;
    amount: string;
    currency: string;
  }[];
};

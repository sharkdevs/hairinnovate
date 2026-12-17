export type { Paged } from "./queue";
export type RequestRow = {
  id: string;
  reference: string;
  name: string;
  phone: string;
  description: string;
  status: string;
  specification: Record<string, string> | null;
  serviceTypeId: string;
  createdAt: string;
  serviceType: { name: string; active: boolean };
  job: { id: string; jobNumber: string } | null;
};
export type Service = { id: string; name: string; kind: string };
export type ServiceType = Service & {
  indicativePrice: string | null;
  currency: string;
  active: boolean;
};
export type Quote = {
  id?: string;
  scope: string;
  revision?: number;
  total?: string;
  deposit?: string;
  currency?: string;
  dueAt?: string | null;
  specification?: Record<string, string> | null;
  lines?: { description: string; quantity: number; unitPrice: string }[];
  approval: { decision: string } | null;
};
export type Job = {
  id: string;
  jobNumber: string;
  status: string;
  itemDescription: string;
  instructions: string;
  dueAt: string | null;
  conditionOnIntake?: string;
  assignedTo?: string | null;
  assignee?: { id: string; name: string } | null;
  customer?: { name: string; phone?: string };
  serviceType?: { name: string; kind: string };
  collectorName?: string;
  amountPaid?: string;
  approvedTotal?: string | null;
  currency?: string;
  specification?: Record<string, string> | null;
  quotes?: Quote[];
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
    variant?: { sku: string };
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
  handover?: { createdAt: string } | null;
};

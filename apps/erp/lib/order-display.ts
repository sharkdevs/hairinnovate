// Pure display helpers for the sales registers. They carry no domain rules: each value shown still
// comes from the API's own fields, so the pills, dates and paging below only restate it.

export type Tone = "good" | "bad" | "warn" | "info" | "neutral";

// The orders API returns this many rows unless asked otherwise.
export const ORDER_PAGE_SIZE = 30;

const orderTones: Record<string, Tone> = {
  PENDING_PAYMENT: "warn",
  CONFIRMED: "info",
  PROCESSING: "info",
  READY_FOR_PICKUP: "info",
  READY_FOR_DISPATCH: "info",
  SHIPPED: "info",
  COMPLETED: "good",
  CANCELLED: "bad",
  REFUNDED: "bad",
};
const paymentTones: Record<string, Tone> = {
  UNPAID: "warn",
  PENDING: "warn",
  PARTIALLY_PAID: "warn",
  SUCCEEDED: "good",
  FAILED: "bad",
  CANCELLED: "bad",
  PARTIALLY_REFUNDED: "bad",
  REFUNDED: "bad",
};

export const orderTone = (status: string): Tone =>
  orderTones[status] ?? "neutral";
export const paymentTone = (status: string): Tone =>
  paymentTones[status] ?? "neutral";

// An amount is owed only when it has a non-zero, positive value; "0.00" and "0" are settled.
export function owes(amount: string) {
  return !amount.trim().startsWith("-") && /[1-9]/.test(amount);
}

const day = new Intl.DateTimeFormat("en-KE", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Africa/Nairobi",
});
const clock = new Intl.DateTimeFormat("en-KE", {
  timeStyle: "short",
  timeZone: "Africa/Nairobi",
});

// Two lines for a table cell; the time zone is always Nairobi, never the viewer's.
export function nairobiParts(iso: string) {
  const at = new Date(iso);
  return { date: day.format(at), time: clock.format(at) };
}

export function pageRange(offset: number, count: number) {
  return {
    page: Math.floor(offset / ORDER_PAGE_SIZE) + 1,
    from: count ? offset + 1 : 0,
    to: offset + count,
  };
}

export type RegisterRow = {
  id: string;
  href: string;
  orderNumber: string;
  receiptNumber: string | null;
  channel: string;
  status: string;
  statusTone: Tone;
  holdEnds: { iso: string; text: string } | null;
  paymentStatus: string;
  paymentTone: Tone;
  currency: string;
  total: string;
  paid: string;
  balance: string;
  createdAt: string;
  date: string;
  time: string;
};

export type RegisterChip = {
  key: "reference" | "status";
  label: string;
  value: string;
  href: string;
};

export type RegisterView = {
  rows: RegisterRow[];
  reference: string;
  status: string;
  chips: RegisterChip[];
  clearHref: string;
  // Identifies the filters alone, and the filters with the page; used to remount the form and the selection.
  filterKey: string;
  queryKey: string;
  page: number;
  from: number;
  to: number;
  previousHref: string | null;
  nextHref: string | null;
};

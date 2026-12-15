type OrderPayment = {
  status: string;
  paymentStatus: string;
  expiresAt: string | null;
};

export type PaymentStep =
  | "start"
  | "retry"
  | "waiting"
  | "unresolved"
  | "ended"
  | "cancelled"
  | "check"
  | "settled";

/**
 * What a shopper can do about payment, from the private order projection.
 * Initiation is offered only while the hold is valid and no attempt is pending.
 * The API stays authoritative: it rechecks expiry and attempts on every initiation.
 */
export function paymentStep(
  order: OrderPayment,
  now = Date.now(),
): PaymentStep {
  if (order.status === "CANCELLED") return "cancelled";
  if (order.status !== "PENDING_PAYMENT") return "settled";
  const end = order.expiresAt ? Date.parse(order.expiresAt) : NaN;
  if (!(end > now))
    return order.paymentStatus === "PENDING" ? "unresolved" : "ended";
  if (order.paymentStatus === "UNPAID") return "start";
  if (order.paymentStatus === "FAILED") return "retry";
  return order.paymentStatus === "PENDING" ? "waiting" : "check";
}

export const canInitiate = (step: PaymentStep) =>
  step === "start" || step === "retry";

export const paymentGuidance: Record<
  PaymentStep,
  { note: string; next: string }
> = {
  start: {
    note: "Initiate the test payment once while your stock is held. No money moves.",
    next: "Initiate the test payment.",
  },
  retry: {
    note: "The last test payment didn’t go through and no payment was received. You can initiate it again while your stock is held.",
    next: "Initiate the test payment again.",
  },
  waiting: {
    note: "A test payment is pending. Don’t initiate it again: wait for the result, then use Refresh status to check it.",
    next: "Wait for the test payment result.",
  },
  unresolved: {
    note: "The stock hold ended while the test payment was still pending. Don’t initiate it again: use Refresh status to see the final result. If the order is cancelled, start a new order from the shop.",
    next: "Refresh to see the final status.",
  },
  ended: {
    note: "The stock hold has ended, so this order can no longer be paid. Use Refresh status to see it close, then start a new order from the shop if you still want these items.",
    next: "Refresh to see the final status.",
  },
  cancelled: {
    note: "This order is cancelled and can no longer be paid. Start a new order from the shop if you still want these items.",
    next: "",
  },
  check: {
    note: "Use Refresh status to check the latest payment status before doing anything else.",
    next: "Refresh to see the latest status.",
  },
  settled: { note: "", next: "" },
};

/** Initiation outcomes the shopper must check rather than assume. Other statuses use the general message. */
export function paymentProblem(status: number) {
  if (status === 409)
    return "Nothing new was started: this order’s payment status changed or its stock hold ended. Use Refresh status to see the current details before doing anything else.";
  if (status === 429)
    return "Too many attempts. Wait a moment, then use Refresh status before trying again.";
  if (status >= 500)
    return "We couldn’t confirm whether the test payment started. Don’t assume it failed or initiate it again yet: use Refresh status. If the payment shows Pending, wait for the result.";
  return null;
}

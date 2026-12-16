"use client";

import {
  createContext,
  useActionState,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Submit, type FormAction, type Result } from "@hair/ui/forms";
import { paymentGuidance } from "@/lib/payment-step";

type Flow = {
  state: Result;
  dispatch: (form: FormData) => void;
  pending: boolean;
  lapsed: boolean;
};
const PaymentContext = createContext<Flow | null>(null);
const longestTimer = 2_147_483_647;

/**
 * Shares one initiation across the tracking page. Without an action it only renders its children,
 * so prompts outside a startable state stay as the server wrote them.
 */
export function PaymentFlow({
  action,
  holdEnds,
  children,
}: {
  action?: FormAction;
  holdEnds?: string;
  children: ReactNode;
}) {
  return action && holdEnds ? (
    <ActiveFlow action={action} holdEnds={holdEnds}>
      {children}
    </ActiveFlow>
  ) : (
    children
  );
}

function ActiveFlow({
  action,
  holdEnds,
  children,
}: {
  action: FormAction;
  holdEnds: string;
  children: ReactNode;
}) {
  const [state, dispatch, pending] = useActionState<Result, FormData>(
    action,
    {},
  );
  const [lapsed, setLapsed] = useState(false);
  // A page left open past its hold stops offering initiation. The API still rechecks the hold.
  useEffect(() => {
    const wait = Math.max(0, Date.parse(holdEnds) - Date.now() || 0);
    const timer = setTimeout(
      () => setLapsed(true),
      Math.min(wait, longestTimer),
    );
    return () => clearTimeout(timer);
  }, [holdEnds]);
  return (
    <PaymentContext value={{ state, dispatch, pending, lapsed }}>
      {children}
    </PaymentContext>
  );
}

/** An invitation to pay, withdrawn while a request is pending, after any answer and once the hold lapses. */
export function PaymentPrompt({ children }: { children: ReactNode }) {
  const flow = useContext(PaymentContext);
  const quiet =
    flow &&
    (flow.pending || flow.lapsed || !!flow.state.error || !!flow.state.message);
  return quiet ? null : children;
}

export function HoldLabel({ ended }: { ended: boolean }) {
  const flow = useContext(PaymentContext);
  return ended || flow?.lapsed ? "Stock hold ended" : "Stock hold ends";
}

/**
 * Offers one test payment initiation. After any answer the button is withdrawn
 * until the shopper refreshes the status, so a pending payment isn't started twice.
 */
export function TestPayment() {
  const flow = useContext(PaymentContext);
  const outcome = useRef<HTMLParagraphElement>(null);
  const state = flow?.state;
  const answered = !!(state?.error || state?.message);
  useEffect(() => {
    if (answered) outcome.current?.focus();
  }, [state, answered]);
  if (!flow || !state) return null;
  return (
    <form action={flow.dispatch} className="form">
      {state.error && (
        <p ref={outcome} tabIndex={-1} role="alert" className="notice error">
          {state.error}
        </p>
      )}
      {state.message && (
        <p ref={outcome} tabIndex={-1} role="status" className="notice">
          {state.message}
        </p>
      )}
      {!answered &&
        (flow.lapsed && !flow.pending ? (
          <p role="status" className="notice error">
            {paymentGuidance.ended.note}
          </p>
        ) : (
          <Submit>Initiate test payment</Submit>
        ))}
    </form>
  );
}

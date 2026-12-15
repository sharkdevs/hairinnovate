"use client";

import { useActionState, useEffect, useRef } from "react";
import { Submit, type FormAction, type Result } from "@hair/ui/forms";

/**
 * Offers one test payment initiation. After any answer the button is withdrawn
 * until the shopper refreshes the status, so a pending payment isn't started twice.
 */
export function TestPayment({ action }: { action: FormAction }) {
  const [state, dispatch] = useActionState<Result, FormData>(action, {});
  const outcome = useRef<HTMLParagraphElement>(null);
  const answered = !!(state.error || state.message);
  useEffect(() => {
    if (answered) outcome.current?.focus();
  }, [state, answered]);
  return (
    <form action={dispatch} className="form">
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
      {!answered && <Submit>Initiate test payment</Submit>}
    </form>
  );
}

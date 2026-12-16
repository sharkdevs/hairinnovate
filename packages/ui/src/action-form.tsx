"use client";

import { useActionState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";

export type Result = {
  error?: string;
  message?: string;
  receipt?: { label: string; value: string; private?: boolean }[];
};
export type FormAction = (previous: Result, data: FormData) => Promise<Result>;

export function Submit({
  children,
  secondary = false,
  disabled = false,
}: {
  children: ReactNode;
  secondary?: boolean;
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className={secondary ? "button secondary" : "button"}
      disabled={disabled || pending}
    >
      {pending ? "Please wait…" : children}
    </button>
  );
}

export function ActionForm({
  action,
  children,
  className = "form",
  afterReceipt,
}: {
  action: FormAction;
  children: ReactNode;
  className?: string;
  afterReceipt?: ReactNode;
}) {
  const [state, dispatch] = useActionState(action, {});
  return (
    <form action={dispatch} className={className}>
      {state.error && (
        <p role="alert" className="notice error">
          {state.error}
        </p>
      )}
      {state.message && (
        <p role="status" className="notice">
          {state.message}
        </p>
      )}
      {state.receipt && (
        <dl className="summary panel">
          {state.receipt.map((r) => (
            <div key={r.label}>
              <dt>{r.label}</dt>
              <dd>
                {r.private ? (
                  <details>
                    <summary>Reveal private code</summary>
                    <span className="token">{r.value}</span>
                  </details>
                ) : (
                  r.value
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {state.receipt && afterReceipt ? afterReceipt : children}
    </form>
  );
}

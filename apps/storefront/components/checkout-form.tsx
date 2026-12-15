"use client";
import { useActionState, useEffect, useRef } from "react";
import { Submit } from "@hair/ui/forms";
import type { CheckoutReview } from "@hair/contracts";
import type { CheckoutField, CheckoutState } from "@/lib/bag-review";
import { FulfilmentFields } from "./fulfilment-fields";

const order: CheckoutField[] = [
  "name",
  "phone",
  "method",
  "address",
  "confirm",
];

function TextField({
  id,
  label,
  hint,
  error,
  ...input
}: {
  id: CheckoutField;
  label: string;
  hint?: string;
  error?: string;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  const described = [
    hint && `checkout-${id}-hint`,
    error && `checkout-${id}-error`,
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div className="field">
      <label htmlFor={`checkout-${id}`}>{label}</label>
      {hint && (
        <p id={`checkout-${id}-hint`} className="field-hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={`checkout-${id}-error`} className="field-error">
          {error}
        </p>
      )}
      <input
        id={`checkout-${id}`}
        name={id}
        required
        aria-invalid={error ? true : undefined}
        aria-describedby={described || undefined}
        {...input}
      />
    </div>
  );
}

export function CheckoutForm({
  action,
  review,
  currency,
  subtotal,
  trade = false,
  check = false,
  heading,
  children,
  recovery,
}: {
  action: (state: CheckoutState, form: FormData) => Promise<CheckoutState>;
  review: CheckoutReview;
  currency: string;
  subtotal: string;
  trade?: boolean;
  /** The bag already has an order: the same submission only retrieves it. */
  check?: boolean;
  heading?: React.ReactNode;
  children?: React.ReactNode;
  recovery?: React.ReactNode;
}) {
  const [state, dispatch] = useActionState(action, {});
  const summary = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.error) summary.current?.focus();
  }, [state]);
  if (state.submitted) return recovery;
  const errors = state.errors ?? {},
    values = state.values,
    listed = order.filter((k) => errors[k]);
  const alert = state.error && (
    <div
      role="alert"
      className="notice error error-summary"
      tabIndex={-1}
      ref={summary}
    >
      <p>{state.error}</p>
      {listed.length > 0 && (
        <ul>
          {listed.map((k) => (
            <li key={k}>
              <a
                href={`#checkout-${k}`}
                onClick={(e) => {
                  const target = document.getElementById(`checkout-${k}`);
                  if (!target) return;
                  e.preventDefault();
                  target.focus();
                  target.scrollIntoView({ block: "center" });
                }}
              >
                {errors[k]}
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
  if (state.closed)
    return (
      <div className="panel form checkout-form">
        {alert}
        <div className="actions">
          <a className="button" href="/track">
            Track your order
          </a>
          <a href="/contact">Contact the team</a>
          <a href="/cart">Back to bag</a>
        </div>
      </div>
    );
  const form = (
    <form action={dispatch} className="panel form checkout-form" noValidate>
      {alert}
      {!check && (
        // Plain content ahead of the first field, so it never competes with the form's own alerts.
        <p id="checkout-pilot-notice" className="notice">
          Pilot test: use fictional details only. A test order is recorded in
          the pilot only. It takes no real payment, dispatches nothing and sends
          no message.
        </p>
      )}
      {!trade && (
        <>
          <p className="eyebrow">Your details</p>
          <h2>Contact details</h2>
          <TextField
            id="name"
            label="Full name"
            autoComplete="name"
            maxLength={120}
            defaultValue={values?.name}
            error={errors.name}
          />
          <TextField
            id="phone"
            label="Phone number"
            hint="Kenyan mobile, for example 0712 345 678 or +254 712 345 678."
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            maxLength={32}
            defaultValue={values?.phone}
            error={errors.phone}
          />
        </>
      )}
      <FulfilmentFields
        review={review}
        currency={currency}
        subtotal={subtotal}
        initial={values}
        errors={errors}
        estimates={!check}
      />
      <div className="field">
        <label className="check">
          <input
            type="checkbox"
            name="confirm"
            id="checkout-confirm"
            required
            aria-invalid={errors.confirm ? true : undefined}
            aria-describedby={
              errors.confirm ? "checkout-confirm-error" : undefined
            }
          />
          {check
            ? "These are exactly the details I used when this bag was ordered."
            : trade
              ? "I confirm the quoted quantities, prices and test trade order."
              : "I confirm the items, total and contact details for this test order."}
        </label>
        {errors.confirm && (
          <p id="checkout-confirm-error" className="field-error">
            {errors.confirm}
          </p>
        )}
      </div>
      <Submit>
        {check
          ? "Show my order"
          : trade
            ? "Place test trade order"
            : "Place test order"}
      </Submit>
      {check ? (
        <p className="muted">
          Can’t match it? <a href="/track">Track your order</a>
          {" · "}
          <a href="/contact">Contact the team</a>
        </p>
      ) : (
        <a className="quiet-link" href="/cart">
          Review updated bag
        </a>
      )}
    </form>
  );
  if (check) return form;
  return (
    <>
      {heading}
      <div className="checkout-layout">
        {children}
        {form}
      </div>
    </>
  );
}

"use client";
import { useActionState, useEffect, useRef, useState } from "react";
import { Money } from "@hair/ui";
import { Submit } from "@hair/ui/forms";
import type { CheckoutReview } from "@hair/contracts";
import type { CheckoutField, CheckoutState } from "@/lib/bag-review";
import { FulfilmentFields, type Method } from "./fulfilment-fields";
import { RetailMoney } from "./retail-money";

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

function StepHeading({
  id,
  step,
  children,
}: {
  id: string;
  step: number;
  children: string;
}) {
  return (
    <h2 id={id} className="step-heading">
      <span className="step-number" aria-hidden="true">
        {step}
      </span>
      {children}
    </h2>
  );
}

export function CheckoutForm({
  action,
  review,
  currency,
  subtotal,
  trade = false,
  account,
  check = false,
  heading,
  summaryTitle = "Your selection",
  lines,
  recovery,
}: {
  action: (state: CheckoutState, form: FormData) => Promise<CheckoutState>;
  review: CheckoutReview;
  currency: string;
  subtotal: string;
  trade?: boolean;
  account?: { name: string; phone: string };
  /** The cart already has an order: the same submission only retrieves it. */
  check?: boolean;
  heading?: React.ReactNode;
  summaryTitle?: string;
  /** Server-rendered summary lines for the running total. */
  lines?: React.ReactNode;
  recovery?: React.ReactNode;
}) {
  const [state, dispatch] = useActionState(action, {});
  const [method, setMethod] = useState<Method>(
    state.values?.method === "DELIVERY" && review.DELIVERY
      ? "DELIVERY"
      : "PICKUP",
  );
  const summary = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state.error) summary.current?.focus();
  }, [state]);
  if (state.submitted) return recovery;
  const delivery = method === "DELIVERY" && review.DELIVERY;
  const errors = state.errors ?? {},
    values = state.values,
    listed = order.filter((k) => errors[k] && (k !== "address" || delivery));
  const error = errors.address && !listed.length ? undefined : state.error;
  const price = (amount: string) =>
    trade ? (
      <Money amount={amount} currency={currency} />
    ) : (
      <RetailMoney amount={amount} currency={currency} />
    );
  const alert = error && (
    <div
      role="alert"
      className="notice error error-summary"
      tabIndex={-1}
      ref={summary}
    >
      <p>{error}</p>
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
      {state.review && <a href="/cart">Review updated cart</a>}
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
          <a href="/account">Customer account</a>
          <a href="/cart">Back to cart</a>
        </div>
      </div>
    );
  const contact = account ? (
    <div className="stack">
      <div>
        <strong className="break-words">{account.name}</strong>
        <p>{account.phone}</p>
      </div>
      <p className="muted">
        {check
          ? "Use the same account you ordered with."
          : "Signed in for retail checkout."}{" "}
        <a href="/account">Review account</a>
      </p>
    </div>
  ) : (
    !trade && (
      <>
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
    )
  );
  const fulfilment = (labelledBy?: string) => (
    <FulfilmentFields
      review={review}
      method={method}
      onMethod={setMethod}
      address={values?.address}
      errors={errors}
      estimates={!check}
      labelledBy={labelledBy}
      price={price}
    />
  );
  const confirm = (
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
          ? "These are exactly the details I used when this cart was ordered."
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
  );
  if (check)
    return (
      <form action={dispatch} className="panel form checkout-form" noValidate>
        {alert}
        {contact && (
          <>
            <h2>Contact details</h2>
            {contact}
          </>
        )}
        {fulfilment()}
        {confirm}
        <Submit>Show my order</Submit>
        <p className="muted">
          Can’t match it? <a href="/track">Track your order</a>
          {" · "}
          <a href="/contact">Contact the team</a>
        </p>
      </form>
    );
  const selected = delivery || review.PICKUP;
  let step = 0;
  return (
    <>
      {heading}
      <form action={dispatch} className="checkout-form" noValidate>
        {alert}
        <div className="checkout-grid">
          {/* Plain content ahead of the first field, so it never competes with the form's own alerts. */}
          <p id="checkout-pilot-notice" className="notice checkout-notice">
            Pilot test: use fictional details only. A test order is recorded in
            the pilot only. It takes no real payment, dispatches nothing and
            sends no message.
          </p>
          {contact && (
            <section className="checkout-step" aria-labelledby="step-contact">
              <StepHeading id="step-contact" step={++step}>
                Contact details
              </StepHeading>
              {contact}
            </section>
          )}
          <section className="checkout-step" aria-labelledby="step-fulfilment">
            <StepHeading id="step-fulfilment" step={++step}>
              Pickup or delivery
            </StepHeading>
            {fulfilment("step-fulfilment")}
          </section>
          {/* The running summary is read before the confirmation at every width. */}
          <aside
            className="order-summary checkout-summary"
            aria-labelledby="checkout-review"
          >
            <div className="summary-head">
              <h2 id="checkout-review">{summaryTitle}</h2>
              <a href="/cart">Edit cart</a>
            </div>
            {lines}
            <dl className="summary" aria-live="polite">
              <div>
                <dt>Items subtotal</dt>
                <dd>{price(subtotal)}</dd>
              </div>
              <div>
                <dt>{delivery ? "Delivery fee" : "Pickup fee"}</dt>
                <dd>{price(selected.fee)}</dd>
              </div>
              <div className="summary-total">
                <dt>Order total</dt>
                <dd>{price(selected.total)}</dd>
              </div>
            </dl>
            <p className="summary-note">
              Stock and prices are checked again when you place the order.
            </p>
          </aside>
          <section
            className="checkout-step checkout-confirm"
            aria-labelledby="step-confirm"
          >
            <StepHeading id="step-confirm" step={++step}>
              Review and confirm
            </StepHeading>
            {confirm}
            <Submit>
              {trade ? "Place test trade order" : "Place test order"}
            </Submit>
          </section>
        </div>
      </form>
    </>
  );
}

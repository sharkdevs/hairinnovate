"use client";
import { useActionState } from "react";
import Link from "next/link";
import type { ReviewedPayment } from "@hair/contracts/payment-review";
import { Field, Money, localDate, statusLabel } from "@hair/ui";
import { Submit } from "@hair/ui/forms";

export type LookupState = {
  error?: string;
  payment?: ReviewedPayment;
  page?: number;
};

export function PaymentLookup({
  action,
}: {
  action: (data: FormData) => Promise<LookupState>;
}) {
  const [{ payment, error, page = 1 }, submit, pending] = useActionState<
    LookupState,
    FormData
  >((_, form) => action(form), {});
  return (
    <section className="panel stack">
      <h2>Find a payment</h2>
      <form className="form" action={submit}>
        <Field label="Payment ID or provider reference">
          <input
            name="reference"
            required
            autoComplete="off"
            maxLength={80}
            aria-describedby="lookup-help"
          />
        </Field>
        <p id="lookup-help" className="muted">
          Use the exact reference, not a private access code. All times are in
          Nairobi.
        </p>
        <Submit>Find payment</Submit>
      </form>
      {error && !pending && (
        <p role="alert" className="notice error">
          {error}
        </p>
      )}
      <div aria-live="polite" aria-busy={pending}>
        {payment && !pending && (
          <section aria-label="Payment details" className="stack">
            <PaymentDetails payment={payment} />
            {(page > 1 || payment.hasMoreAttempts) && (
              <form className="actions" action={submit}>
                <input
                  type="hidden"
                  name="reference"
                  value={payment.paymentId}
                />
                {page > 1 && (
                  <button
                    className="button secondary"
                    name="page"
                    value={page - 1}
                  >
                    Newer attempts
                  </button>
                )}
                {payment.hasMoreAttempts && (
                  <button
                    className="button secondary"
                    name="page"
                    value={page + 1}
                  >
                    Older attempts
                  </button>
                )}
              </form>
            )}
          </section>
        )}
      </div>
    </section>
  );
}

export function PaymentDetails({ payment: p }: { payment: ReviewedPayment }) {
  return (
    <article className="stack">
      <div className="row between">
        <h3>
          <Link
            className="token"
            prefetch={false}
            href={`/orders/${p.order.id}`}
          >
            {p.order.orderNumber}
          </Link>
        </h3>
        <span className="pill">
          {statusLabel(p.method)} / {statusLabel(p.status)}
        </span>
      </div>
      <div className="two">
        <div>
          <p>
            Payment ID <span className="token">{p.paymentId}</span>
          </p>
          <p>
            Recorded {localDate(p.createdAt)} · {statusLabel(p.order.status)}
          </p>
          <p>
            Amount <Money amount={p.amount} currency={p.currency} />
          </p>
          <p>
            Captured <Money amount={p.captured} currency={p.currency} /> ·
            Refunded <Money amount={p.refunded} currency={p.currency} />
          </p>
          {p.order.expiresAt && (
            <p>
              {p.order.deadlinePassed && p.captured === "0.00"
                ? "Payment window expired"
                : "Payment deadline"}{" "}
              {localDate(p.order.expiresAt)}
            </p>
          )}
        </div>
        <div className="stack">
          {p.attempts.map((a) => (
            <div key={a.id} className="callout">
              <strong>Attempt: {statusLabel(a.status)}</strong>
              <p className="token">{a.providerReference}</p>
              <p>Started {localDate(a.createdAt)}</p>
              <p>
                {a.resolvedAt
                  ? `Resolved ${localDate(a.resolvedAt)}`
                  : "No resolution recorded"}
              </p>
              {a.lateSuccessAt && (
                <div
                  className="notice stack"
                  role="group"
                  aria-label="Late success exception"
                >
                  <strong>
                    Late success received {localDate(a.lateSuccessAt)}
                  </strong>
                  <p>
                    A signed test success matched this attempt after the payment
                    window expired, so it was rejected. Nothing was captured,
                    the order was not marked paid and no stock was sold.
                  </p>
                  <p>
                    Verify it with the provider using this payment ID and
                    provider reference, never a screenshot. This page only
                    records the exception; it cannot settle, reopen or refund
                    the order.
                  </p>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </article>
  );
}

"use client";
import { useActionState, useEffect, useRef } from "react";
import { Submit } from "@hair/ui/forms";
import type { CheckoutState } from "@/lib/bag-review";
import type { openCheck } from "@/lib/cart-actions";
import { alreadySubmitted } from "@/lib/checkout-outcome";
import { CheckoutForm } from "./checkout-form";

type Entry = Awaited<ReturnType<typeof openCheck>>;

/** A conflict knows the checkout channel; the read-only bag lets the shopper choose it. */
export function CheckEntry({
  openAction,
  checkAction,
  account,
  trade,
}: {
  openAction: (_: unknown, form: FormData) => Promise<Entry>;
  checkAction: (
    trade: boolean,
    state: CheckoutState,
    form: FormData,
  ) => Promise<CheckoutState>;
  trade?: boolean;
  account?: { name: string; phone: string };
}) {
  const [entry, open] = useActionState<Entry | null, FormData>(
    openAction,
    null,
  );
  const notice = useRef<HTMLParagraphElement>(null);
  const fromCheckout = trade !== undefined;
  useEffect(() => {
    if (entry || fromCheckout) notice.current?.focus();
  }, [entry, fromCheckout]);
  if (entry && "review" in entry)
    return (
      <div className="stack">
        {fromCheckout ? <h1>Check your order</h1> : <h2>Check your order</h2>}
        <p ref={notice} tabIndex={-1}>
          Only the original details can match. Checking never places another
          order. If prices or options have changed, use Track your order or
          contact the team.
        </p>
        <CheckoutForm
          action={checkAction.bind(null, entry.trade)}
          review={entry.review}
          currency={entry.currency}
          subtotal={entry.subtotal}
          trade={entry.trade}
          account={account}
          check
        />
      </div>
    );
  return (
    <div className={fromCheckout ? "panel form checkout-form" : "stack"}>
      {fromCheckout && <h1>Find your order</h1>}
      {(entry || fromCheckout) && (
        <p role="alert" className="notice error" ref={notice} tabIndex={-1}>
          {entry ? entry.error : alreadySubmitted}
        </p>
      )}
      <div className="actions">
        {!entry && (
          <form action={open}>
            <Submit>
              {fromCheckout
                ? "Check your order"
                : "Check with the same details"}
            </Submit>
          </form>
        )}
        {!entry && !fromCheckout && (
          <form action={open}>
            <input type="hidden" name="trade" value="1" />
            <Submit secondary>Check a trade order</Submit>
          </form>
        )}
        <a href="/track">Track your order</a>
        <a href="/contact">Contact the team</a>
        {entry && trade !== false && <a href="/account">Customer account</a>}
        {fromCheckout && <a href="/cart">Back to cart</a>}
      </div>
    </div>
  );
}

"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import type { AddResult } from "@/lib/cart-actions";
import { publishBagUnits } from "./bag-count";
import { Icon } from "./studio-icons";

const addedTickMs = 2500;

/**
 * True for a short while after this option was added, so the button itself confirms the add where the shopper is
 * looking, even when the status below it is out of view. Another option, or a refusal, never shows the tick.
 */
export function useJustAdded(state: AddResult, current: string | undefined) {
  const [expired, setExpired] = useState<AddResult | null>(null);
  useEffect(() => {
    if (!state.message) return;
    const t = setTimeout(() => setExpired(state), addedTickMs);
    return () => clearTimeout(t);
  }, [state]);
  return (
    !!state.message &&
    state !== expired &&
    (!state.variantId || state.variantId === current)
  );
}

/**
 * The add button. Its name starts with the visible words, so speech input can use them; `item` adds exactly what is
 * added. It stays enabled while showing "Added": pressing it again adds the same option and quantity again.
 */
export function AddButton({
  added,
  disabled,
  item,
  icon = false,
  className = "button",
}: {
  added: boolean;
  disabled: boolean;
  item?: string;
  icon?: boolean;
  className?: string;
}) {
  const { pending } = useFormStatus();
  const text = pending ? "Adding…" : added ? "Added" : "Add to cart";
  return (
    <button
      type="submit"
      className={added && !pending ? `${className} is-added` : className}
      disabled={disabled || pending}
      aria-label={item ? `${text}: ${item}` : undefined}
    >
      {added && !pending ? <Icon name="check" /> : icon && <Icon name="cart" />}
      {text}
    </button>
  );
}

/**
 * What an add to cart did, where it was pressed: the page and scroll position stay put, the header bag updates,
 * and View cart is there for when the shopper is ready. Like every shop form, the confirmation is a status and a
 * refusal an alert.
 */
export function AddFeedback({
  state,
  current,
  compact = false,
}: {
  state: AddResult;
  /** The option selected now. A result about another option is hidden, so it never reads as the new choice. */
  current: string | undefined;
  /** A product card shows a short confirmation; the full sentence is still announced. */
  compact?: boolean;
}) {
  useEffect(() => {
    if (state.units !== undefined) publishBagUnits(state.units);
  }, [state]);
  if (state.variantId && state.variantId !== current) return null;
  return (
    <>
      {state.message && (
        <p
          role="status"
          className={compact ? "add-notice compact" : "add-notice"}
        >
          <Icon name="check" />
          <span>
            {compact ? (
              <>
                <span aria-hidden="true">Added to your cart.</span>
                <span className="sr-only">{state.message}</span>
              </>
            ) : (
              state.message
            )}{" "}
            <Link href="/cart" className="view-cart">
              View cart
            </Link>
          </span>
        </p>
      )}
      {state.error && (
        <p role="alert" className="notice error add-error">
          {state.error}
          {state.openCart && (
            <>
              {" "}
              <Link href="/cart" className="view-cart">
                View cart
              </Link>
            </>
          )}
        </p>
      )}
    </>
  );
}

"use client";
import Link from "next/link";
import { useState } from "react";
import type { CheckoutReview } from "@hair/contracts";

export type Method = "PICKUP" | "DELIVERY";

/** The pickup or delivery choice. The form owns the method so its running summary shows the matching fee and total. */
export function FulfilmentFields({
  review,
  method,
  onMethod,
  address,
  errors = {},
  estimates = true,
  labelledBy,
  price,
}: {
  review: CheckoutReview;
  method: Method;
  onMethod: (method: Method) => void;
  address?: string;
  errors?: { method?: string; address?: string };
  /** Off when checking an existing order: today's fees and totals aren't what that order recorded. */
  estimates?: boolean;
  /** The visible step heading that names this choice; without one the group has its own legend. */
  labelledBy?: string;
  price: (amount: string) => React.ReactNode;
}) {
  const delivery = method === "DELIVERY" && !!review.DELIVERY;
  const [draft, setDraft] = useState(address ?? "");
  return (
    <>
      {/* Both keys come from the reviewed page; the server uses the one for the submitted method. */}
      <input type="hidden" name="pickupReviewKey" value={review.PICKUP.key} />
      {review.DELIVERY && (
        <input
          type="hidden"
          name="deliveryReviewKey"
          value={review.DELIVERY.key}
        />
      )}
      <fieldset
        className="fulfilment-choice"
        aria-labelledby={labelledBy}
        aria-describedby={errors.method ? "checkout-method-error" : undefined}
      >
        {!labelledBy && <legend>Pickup or delivery</legend>}
        {errors.method && (
          <p id="checkout-method-error" className="field-error">
            {errors.method}
          </p>
        )}
        <div className="method-options">
          {/* A form action resets radios to their defaults, including after validation errors. */}
          <label className="method-card">
            <input
              type="radio"
              name="method"
              value="PICKUP"
              id="checkout-method"
              defaultChecked={!delivery}
              onChange={() => onMethod("PICKUP")}
            />
            <span className="method-text">
              <strong>Pickup</strong>
              <small>Collect from the pilot showroom</small>
            </span>
            {estimates && (
              <span className="method-fee">{price(review.PICKUP.fee)}</span>
            )}
          </label>
          {review.DELIVERY && (
            <label className="method-card">
              <input
                type="radio"
                name="method"
                value="DELIVERY"
                defaultChecked={delivery}
                onChange={() => onMethod("DELIVERY")}
              />
              <span className="method-text">
                <strong>Delivery</strong>
                <small>Test delivery to an address you enter</small>
              </span>
              {estimates && (
                <span className="method-fee">{price(review.DELIVERY.fee)}</span>
              )}
            </label>
          )}
        </div>
        {!review.DELIVERY &&
          (estimates ? (
            <p className="muted">Delivery isn’t offered for this test order.</p>
          ) : (
            <p className="muted">
              Used delivery? It can’t be checked here. Use Track your order or
              contact the team.
            </p>
          ))}
      </fieldset>
      {delivery && (
        <div className="field">
          <label htmlFor="checkout-address">Delivery address</label>
          <p id="checkout-address-hint" className="field-hint">
            {estimates
              ? "Building, street, area and town. Use a fictional address."
              : "Use the same fictional address as before."}
          </p>
          {errors.address && (
            <p id="checkout-address-error" className="field-error">
              {errors.address}
            </p>
          )}
          <textarea
            id="checkout-address"
            name="address"
            autoComplete="street-address"
            maxLength={360}
            rows={3}
            required
            value={draft}
            onChange={(event) => setDraft(event.currentTarget.value)}
            aria-invalid={errors.address ? true : undefined}
            aria-describedby={
              errors.address
                ? "checkout-address-hint checkout-address-error"
                : "checkout-address-hint"
            }
          />
        </div>
      )}
      <p className="muted">
        <Link href="/guide#fulfilment">Pickup &amp; delivery guidance</Link>
        {" · "}
        <Link href="/guide#pilot">Pilot data, returns &amp; terms</Link>
      </p>
    </>
  );
}

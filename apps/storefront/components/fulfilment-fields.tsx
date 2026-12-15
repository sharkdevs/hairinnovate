"use client";
import { useState } from "react";
import Link from "next/link";
import { RetailMoney } from "./retail-money";
import type { CheckoutReview } from "@hair/contracts";

export function FulfilmentFields({
  review,
  currency,
  subtotal,
  initial,
  errors = {},
  estimates = true,
}: {
  review: CheckoutReview;
  currency: string;
  subtotal: string;
  initial?: { method: "PICKUP" | "DELIVERY"; address: string };
  errors?: { method?: string; address?: string };
  /** Off when checking an existing order: today's fees and totals aren't what that order recorded. */
  estimates?: boolean;
}) {
  const [delivery, set] = useState(
    initial?.method === "DELIVERY" && !!review.DELIVERY,
  );
  const selected =
    delivery && review.DELIVERY ? review.DELIVERY : review.PICKUP;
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
        aria-describedby={errors.method ? "checkout-method-error" : undefined}
      >
        <legend>Pickup or delivery</legend>
        {errors.method && (
          <p id="checkout-method-error" className="field-error">
            {errors.method}
          </p>
        )}
        <label className="option">
          <input
            type="radio"
            name="method"
            value="PICKUP"
            id="checkout-method"
            defaultChecked={!delivery}
            onChange={() => set(false)}
          />
          <span>
            <strong>Pickup</strong>
            <small>
              Collect at the pilot showroom
              {estimates && (
                <>
                  {" · "}
                  <RetailMoney amount={review.PICKUP.fee} currency={currency} />
                </>
              )}
            </small>
          </span>
        </label>
        {review.DELIVERY ? (
          <label className="option">
            <input
              type="radio"
              name="method"
              value="DELIVERY"
              defaultChecked={delivery}
              onChange={() => set(true)}
            />
            <span>
              <strong>Delivery</strong>
              <small>
                Test delivery
                {estimates && (
                  <>
                    {" fee · "}
                    <RetailMoney
                      amount={review.DELIVERY.fee}
                      currency={currency}
                    />
                  </>
                )}
              </small>
            </span>
          </label>
        ) : estimates ? (
          <p className="muted">Delivery isn’t offered for this test order.</p>
        ) : (
          <p className="muted">
            Used delivery? It can’t be checked here. Use Track your order or
            contact the team.
          </p>
        )}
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
            required
            defaultValue={initial?.address}
            aria-invalid={errors.address ? true : undefined}
            aria-describedby={
              errors.address
                ? "checkout-address-hint checkout-address-error"
                : "checkout-address-hint"
            }
          />
        </div>
      )}
      {estimates && (
        <dl className="summary">
          <div>
            <dt>Items subtotal</dt>
            <dd>
              <RetailMoney amount={subtotal} currency={currency} />
            </dd>
          </div>
          <div>
            <dt>{delivery ? "Delivery fee" : "Pickup fee"}</dt>
            <dd>
              <RetailMoney amount={selected.fee} currency={currency} />
            </dd>
          </div>
          <div>
            <dt>Order total (before final availability check)</dt>
            <dd>
              <RetailMoney amount={selected.total} currency={currency} />
            </dd>
          </div>
        </dl>
      )}
      <p className="muted">
        Use fictional details only.{" "}
        <Link href="/guide#fulfilment">Pickup &amp; delivery guidance</Link>
        {" · "}
        <Link href="/guide#pilot">Pilot data, returns &amp; terms</Link>
      </p>
    </>
  );
}

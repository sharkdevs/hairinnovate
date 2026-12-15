"use client";
import { useState } from "react";
import { Field } from "@hair/ui";
import Link from "next/link";
import { RetailMoney } from "./retail-money";
import type { CheckoutReview } from "@hair/contracts";
export function FulfilmentFields({
  review,
  currency,
}: {
  review: CheckoutReview;
  currency: string;
}) {
  const [delivery, set] = useState(false),
    selected = delivery && review.DELIVERY ? review.DELIVERY : review.PICKUP;
  return (
    <>
      <input type="hidden" name="reviewKey" value={selected.key} />
      <Field label="Fulfilment">
        <select
          name="method"
          value={delivery ? "DELIVERY" : "PICKUP"}
          onChange={(e) => set(e.target.value === "DELIVERY")}
        >
          <option value="PICKUP">Pickup</option>
          {review.DELIVERY && <option value="DELIVERY">Delivery</option>}
        </select>
      </Field>
      {delivery && (
        <Field label="Delivery address">
          <textarea
            name="address"
            autoComplete="street-address"
            maxLength={360}
            required
          />
        </Field>
      )}
      <dl className="summary">
        <div>
          <dt>Fulfilment fee</dt>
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
      <p className="muted">
        Use fictional details only.{" "}
        <Link href="/guide#fulfilment">Pickup &amp; delivery guidance</Link>
        {" · "}
        <Link href="/guide#pilot">Pilot data, returns &amp; terms</Link>
      </p>
    </>
  );
}

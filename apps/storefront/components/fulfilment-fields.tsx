"use client";
import { useState } from "react";
import { Field } from "@hair/ui";
import { RetailMoney } from "./retail-money";
function cents(value: string) {
  const [w, f = ""] = value.split(".");
  return BigInt(w) * 100n + BigInt(f.padEnd(2, "0"));
}
export function FulfilmentFields({
  deliveryFee,
  subtotal,
  currency,
}: {
  deliveryFee?: string;
  subtotal: string;
  currency: string;
}) {
  const [delivery, set] = useState(false),
    fee = delivery && deliveryFee ? deliveryFee : "0.00",
    total = cents(subtotal) + cents(fee);
  return (
    <>
      <Field label="Fulfilment">
        <select
          name="method"
          value={delivery ? "DELIVERY" : "PICKUP"}
          onChange={(e) => set(e.target.value === "DELIVERY")}
        >
          <option value="PICKUP">Pickup</option>
          {deliveryFee && <option value="DELIVERY">Delivery</option>}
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
            <RetailMoney amount={fee} currency={currency} />
          </dd>
        </div>
        <div>
          <dt>Order total (before final availability check)</dt>
          <dd>
            <RetailMoney
              amount={`${total / 100n}.${(total % 100n).toString().padStart(2, "0")}`}
              currency={currency}
            />
          </dd>
        </div>
      </dl>
    </>
  );
}

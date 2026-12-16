"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Field, Money } from "@hair/ui";
import { Submit } from "@hair/ui/forms";
import type { CounterBasket, CounterQuote } from "@hair/contracts";
import { previewSale } from "@/lib/sale-actions";
import { owes } from "@/lib/order-display";
import type { Person } from "@/lib/customer-options";
import type { SaleSearch } from "@/lib/sale-choices";
import { CustomerPicker } from "./customer-picker";
import { PosItems, type RegisterLine } from "./pos-items";

type Option = { id: string; name: string };
function useCounterQuote(basket: CounterBasket | null, revision: number) {
  const [result, set] = useState<{
    basket: CounterBasket;
    revision: number;
    value: CounterQuote | { error: string };
  }>();
  useEffect(() => {
    if (!basket) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const value = await previewSale(basket);
        if (active) set({ basket, revision, value });
      } catch {
        if (active)
          set({
            basket,
            revision,
            value: {
              error: "Could not load this quote. Refresh to try again.",
            },
          });
      }
    }, 200);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [basket, revision]);
  return result && result.basket === basket && result.revision === revision
    ? result.value
    : undefined;
}

export function SaleRegister({
  initial,
  locations,
  customers,
  canTrade,
  canDiscount,
  canChooseCustomer,
}: {
  initial: SaleSearch;
  locations: Option[];
  customers: Person[];
  canTrade: boolean;
  canDiscount: boolean;
  canChooseCustomer: boolean;
}) {
  const [lines, setLines] = useState<RegisterLine[]>([
    { key: 0, id: "", quantity: "1" },
  ]);
  const [locationId, setLocation] = useState(""),
    [customerId, setCustomer] = useState("");
  const [channel, setChannel] = useState<CounterBasket["channel"]>("POS");
  const [discount, setDiscount] = useState(""),
    [reason, setReason] = useState(""),
    [paid, setPaid] = useState("");
  const [revision, refresh] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  // React resets this form after every attempt, and a controlled select then shows its default option
  // rather than its state (facebook/react#30580). Keeping each chosen option as the default, as React
  // does for inputs, keeps the basket for a retry; the unticked confirmation must be ticked again.
  useEffect(() => {
    root.current?.querySelectorAll("option").forEach((o) => {
      if (o.defaultSelected !== o.selected) o.defaultSelected = o.selected;
    });
  });
  const basket = useMemo<CounterBasket | null>(() => {
    if (
      !locationId ||
      (channel === "TRADE" && !customerId) ||
      lines.some(
        (l) =>
          !l.id ||
          !/^[1-9]\d{0,3}$/.test(l.quantity) ||
          Number(l.quantity) > 1000,
      )
    )
      return null;
    return {
      locationId,
      channel,
      ...(customerId && { customerId }),
      items: lines.map((l) => ({
        variantId: l.id,
        quantity: Number(l.quantity),
      })),
      ...(discount && channel === "POS" && { discount: { amount: discount } }),
      ...(paid && { tender: { method: "CASH", amount: paid } }),
    };
  }, [locationId, channel, customerId, lines, discount, paid]);
  const result = useCounterQuote(basket, revision);
  const quote = result && "items" in result ? result : undefined;
  return (
    <div
      ref={root}
      className="sx-builder"
      onKeyDown={(e) => {
        // Enter in a field never records the sale; staff choose Record sale.
        if (e.key === "Enter" && e.target instanceof HTMLInputElement)
          e.preventDefault();
      }}
    >
      <section className="sx-panel stack">
        <h2>Sale items</h2>
        <Field label="Stock location">
          <select
            name="location"
            required
            value={locationId}
            onChange={(e) => setLocation(e.target.value)}
          >
            <option value="" disabled>
              Choose a stock location
            </option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </Field>
        <PosItems
          initial={initial}
          lines={lines}
          set={setLines}
          quote={quote}
          trade={channel === "TRADE"}
        />
      </section>
      <section className="sx-panel stack">
        <h2>Sale details</h2>
        {canTrade && (
          <Field label="Sale channel">
            <select
              name="channel"
              value={channel}
              onChange={(e) => {
                setChannel(e.target.value === "TRADE" ? "TRADE" : "POS");
                setDiscount("");
                setReason("");
              }}
            >
              <option value="POS">Walk-in retail</option>
              <option value="TRADE">Trade (approved account only)</option>
            </select>
          </Field>
        )}
        {canChooseCustomer && (
          <CustomerPicker
            name="customer"
            label={
              channel === "TRADE"
                ? "Approved trade customer"
                : "Customer (leave blank for guest)"
            }
            blankLabel={channel === "TRADE" ? "Choose an account" : "Guest"}
            required={channel === "TRADE"}
            initial={customers}
            value={customerId}
            onChange={setCustomer}
          />
        )}
        {canDiscount && channel === "POS" && (
          <details>
            <summary>Apply a discount</summary>
            <Field label="Discount amount (KES)">
              <input
                name="discount"
                type="number"
                min=".01"
                step=".01"
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
              />
            </Field>
            <Field label="Discount reason">
              <input
                name="reason"
                required={!!discount}
                maxLength={240}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
          </details>
        )}
        <div className="sx-group">
          <h3>Basket quote</h3>
          <div className="sx-quote" aria-live="polite">
            {quote ? (
              <dl className="sx-statement">
                {[
                  ["Subtotal", quote.subtotal],
                  ["Discount", quote.discount],
                  ["Total due", quote.total],
                  ["Balance after tender", quote.balance],
                ].map(([label, amount]) => (
                  <div
                    key={label}
                    data-strong={label === "Total due" ? "true" : undefined}
                  >
                    <dt>{label}</dt>
                    <dd
                      data-tone={
                        label === "Balance after tender"
                          ? owes(amount)
                            ? "bad"
                            : "good"
                          : undefined
                      }
                    >
                      <Money amount={amount} currency={quote.currency} />
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="sx-quote-state">
                {result && "error" in result
                  ? result.error
                  : basket
                    ? "Pricing basket…"
                    : "Choose the location, items and any required trade customer to view the quote."}
              </p>
            )}
            {quote?.issue && <p className="notice error">{quote.issue}</p>}
          </div>
          {basket && (
            <button
              className="button secondary"
              type="button"
              onClick={() => refresh((r) => r + 1)}
            >
              Refresh quote
            </button>
          )}
        </div>
        <div className="sx-group sx-tender">
          <Field label="Cash tender amount (KES)">
            <input
              name="paid"
              type="number"
              min=".01"
              step=".01"
              required
              value={paid}
              onChange={(e) => setPaid(e.target.value)}
            />
          </Field>
          <input
            type="hidden"
            name="expectedPricing"
            value={quote?.pricingKey ?? ""}
          />
          <label className="check">
            <input
              key={quote?.pricingKey ?? "unpriced"}
              type="checkbox"
              name="confirm"
              required
              disabled={!quote?.canSubmit}
            />
            I confirm the selected stock, customer and test cash tender.
          </label>
          <Submit disabled={!quote?.canSubmit}>Record sale</Submit>
        </div>
      </section>
    </div>
  );
}

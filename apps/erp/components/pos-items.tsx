"use client";
import { useState } from "react";
import { Field, Money } from "@hair/ui";
import type { CounterQuote } from "@hair/contracts";
export type Choice = {
  id: string;
  name: string;
  sku: string;
};
export type RegisterLine = { key: number; id: string; quantity: string };
export function PosItems({
  variants,
  lines,
  set,
  quote,
  trade,
}: {
  variants: Choice[];
  lines: RegisterLine[];
  set: (lines: RegisterLine[]) => void;
  quote?: CounterQuote;
  trade: boolean;
}) {
  const [q, search] = useState("");
  return (
    <div className="form">
      <Field label="Find item by name or SKU">
        <input
          type="search"
          value={q}
          onChange={(e) => search(e.target.value)}
        />
      </Field>
      {lines.map((l, i) => {
        const priced = quote?.items.find((x) => x.variantId === l.id),
          options = variants.filter(
            (x) =>
              x.id === l.id ||
              (!lines.some((y) => y.id === x.id) &&
                `${x.name} ${x.sku}`.toLowerCase().includes(q.toLowerCase())),
          );
        return (
          <fieldset className="form" key={l.key}>
            <legend>Sale line {i + 1}</legend>
            <div className="two">
              <Field label="Product option">
                <select
                  required
                  name="variantId"
                  value={l.id}
                  onChange={(e) =>
                    set(
                      lines.map((x) =>
                        x.key === l.key ? { ...x, id: e.target.value } : x,
                      ),
                    )
                  }
                >
                  <option value="" disabled>
                    Choose an option
                  </option>
                  {options.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name} · {x.sku}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Quantity">
                <input
                  type="number"
                  name="quantity"
                  min={1}
                  max={1000}
                  value={l.quantity}
                  required
                  onChange={(e) =>
                    set(
                      lines.map((x) =>
                        x.key === l.key
                          ? { ...x, quantity: e.target.value }
                          : x,
                      ),
                    )
                  }
                />
              </Field>
            </div>
            {priced && quote && (
              <p>
                {trade ? "Approved trade price" : "Retail price"}:{" "}
                <Money amount={priced.unitPrice} currency={quote.currency} />{" "}
                per unit ·{" "}
                <strong>{priced.available} available at this location</strong> ·
                Line total:{" "}
                <Money amount={priced.lineTotal} currency={quote.currency} />
              </p>
            )}
            {lines.length > 1 && (
              <div>
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => set(lines.filter((x) => x.key !== l.key))}
                >
                  Remove line {i + 1}
                </button>
              </div>
            )}
          </fieldset>
        );
      })}
      <div>
        <button
          type="button"
          className="button secondary"
          disabled={lines.length >= Math.min(50, variants.length)}
          onClick={() =>
            set([
              ...lines,
              {
                key: Math.max(...lines.map((x) => x.key)) + 1,
                id: "",
                quantity: "1",
              },
            ])
          }
        >
          Add sale line
        </button>
      </div>
    </div>
  );
}

"use client";
import { useMemo, useState, useTransition } from "react";
import { Field, Money } from "@hair/ui";
import type { CounterQuote } from "@hair/contracts";
import { searchSaleItems } from "@/lib/sale-actions";
import {
  matchesTerm,
  searchNote,
  withChoices,
  type SaleChoice,
} from "@/lib/sale-choices";
export type Choice = SaleChoice;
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
  const [found, setFound] = useState<Choice[]>([]);
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  // Searches only add options, so every line keeps the item it already has.
  const known = useMemo(() => withChoices(variants, found), [variants, found]);
  const find = () => {
    const term = q.trim();
    if (pending) return;
    if (!term) {
      setNote("Enter a name or SKU to search the catalogue.");
      return;
    }
    start(async () => {
      try {
        const result = await searchSaleItems(term);
        if ("error" in result) {
          setNote(result.error);
          return;
        }
        setFound((previous) => withChoices(previous, result.items));
        setNote(searchNote(term, result.items.length, result.hasMore));
      } catch {
        setNote("Could not search the catalogue. Try again.");
      }
    });
  };
  return (
    <div className="form">
      <div role="search" aria-label="Find sale items" className="stack">
        <Field label="Find item by name or SKU">
          <input
            type="search"
            value={q}
            maxLength={120}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              if (!e.nativeEvent.isComposing) find();
            }}
          />
        </Field>
        <div className="actions">
          <button
            type="button"
            className="button secondary"
            onClick={find}
            disabled={pending}
          >
            {pending ? "Searching…" : "Find items"}
          </button>
        </div>
        <p className="muted" aria-live="polite">
          {pending
            ? "Searching the catalogue…"
            : note ||
              "Press Enter or choose Find items to search every sellable item. Matches are added to each line; your sale details stay as they are."}
        </p>
      </div>
      {lines.map((l, i) => {
        const priced = quote?.items.find((x) => x.variantId === l.id),
          options = known.filter(
            (x) =>
              x.id === l.id ||
              (!lines.some((y) => y.id === x.id) && matchesTerm(x, q)),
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
          disabled={lines.length >= 50 || lines.some((x) => !x.id)}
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

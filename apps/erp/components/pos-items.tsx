"use client";
import { useRef, useState } from "react";
import { Field, Money } from "@hair/ui";
import type { CounterQuote } from "@hair/contracts";
import { searchSaleItems } from "@/lib/sale-actions";
import {
  keepPicked,
  lineOptions,
  searchNote,
  type SaleChoice,
  type SaleSearch,
} from "@/lib/sale-choices";
export type Choice = SaleChoice;
export type RegisterLine = { key: number; id: string; quantity: string };
type Found = Extract<SaleSearch, { items: SaleChoice[] }>;
export function PosItems({
  initial,
  lines,
  set,
  quote,
  trade,
}: {
  initial: SaleSearch;
  lines: RegisterLine[];
  set: (lines: RegisterLine[]) => void;
  quote?: CounterQuote;
  trade: boolean;
}) {
  const [term, setTerm] = useState(initial.term);
  const [found, setFound] = useState<Found | undefined>(
    "items" in initial ? initial : undefined,
  );
  const [failure, setFailure] = useState(
    "error" in initial ? initial.error : "",
  );
  const [loading, setLoading] = useState(false);
  const [picked, setPicked] = useState<Record<string, Choice>>({});
  const latest = useRef(0);
  const results = found?.items ?? [];
  const find = async (next: string) => {
    const request = ++latest.current;
    setLoading(true);
    setFailure("");
    let result: SaleSearch;
    try {
      result = await searchSaleItems(next);
    } catch {
      result = {
        term: next.trim(),
        error: "Could not search the catalogue. Check the connection.",
      };
    }
    // A reply to an earlier or abandoned search never replaces newer results.
    if (request !== latest.current) return;
    setLoading(false);
    if ("error" in result) setFailure(result.error);
    else setFound(result);
  };
  const edit = (value: string) => {
    setTerm(value);
    if (loading) {
      latest.current++;
      setLoading(false);
    }
  };
  const choose = (key: number, id: string) => {
    const next = lines.map((x) => (x.key === key ? { ...x, id } : x));
    setPicked(
      keepPicked(
        picked,
        next,
        results.find((c) => c.id === id),
      ),
    );
    set(next);
  };
  const remove = (key: number) => {
    const next = lines.filter((x) => x.key !== key);
    setPicked(keepPicked(picked, next));
    set(next);
  };
  return (
    <div className="form">
      <div role="search" aria-label="Find sale items" className="stack">
        <Field label="Find item by name or SKU">
          <input
            type="search"
            value={term}
            maxLength={120}
            enterKeyHint="search"
            onChange={(e) => edit(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              if (!e.nativeEvent.isComposing) void find(term);
            }}
          />
        </Field>
        <div className="actions">
          <button
            type="button"
            className="button secondary"
            onClick={() => void find(term)}
            disabled={loading}
          >
            {loading ? "Searching…" : "Find items"}
          </button>
          {(term || found?.term) && (
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                setTerm("");
                void find("");
              }}
            >
              Clear search
            </button>
          )}
        </div>
        {failure && (
          <p role="alert" className="notice error">
            {failure} Choose Find items to try again.
          </p>
        )}
        <p className="muted sx-search-help" aria-live="polite">
          {loading
            ? "Searching the catalogue…"
            : found
              ? searchNote(found.term, found.items.length, found.hasMore)
              : ""}{" "}
          Searching keeps the items already chosen and your sale details.
        </p>
      </div>
      {lines.map((l, i) => {
        const priced = quote?.items.find((x) => x.variantId === l.id),
          options = lineOptions(results, picked, lines, l);
        return (
          <fieldset className="form sx-line" key={l.key}>
            <legend>Sale line {i + 1}</legend>
            <div className="two">
              <Field label="Product option">
                <select
                  required
                  name="variantId"
                  value={l.id}
                  onChange={(e) => choose(l.key, e.target.value)}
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
              <p className="sx-priced">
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
                  onClick={() => remove(l.key)}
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

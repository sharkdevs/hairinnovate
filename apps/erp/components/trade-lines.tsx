"use client";

import { useState, useTransition } from "react";
import { Field } from "@hair/ui";
import { searchVariants } from "@/lib/variant-actions";
import { Lens } from "./care";

type Option = { id: string; name: string };
type Row = { key: number };

// One row per SKU; every row posts variantId, price and minimum, which the action reads back by position.
export function TradeLines({ initial }: { initial: Option[] }) {
  const [rows, setRows] = useState<Row[]>([{ key: 0 }]);
  const [next, setNext] = useState(1);
  const [options, setOptions] = useState(initial);
  const [term, setTerm] = useState("");
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();
  const run = () =>
    start(async () => {
      const result = await searchVariants(term);
      if ("error" in result) {
        setNote(result.error);
        return;
      }
      setOptions((current) => {
        const merged = new Map(current.map((o) => [o.id, o]));
        for (const o of result.items) merged.set(o.id, o);
        return [...merged.values()].sort((a, b) =>
          a.name.localeCompare(b.name),
        );
      });
      setNote(
        result.items.length
          ? `Found ${result.items.length} SKU${result.items.length === 1 ? "" : "s"}${result.hasMore ? "; narrow the search to see others" : ""}.`
          : "No SKU matches that name or code.",
      );
    });
  const line = (text: string, index: number) =>
    index === 0 ? text : `${text} for line ${index + 1}`;
  return (
    <div className="care-form">
      <div role="search" aria-label="Find a SKU" className="care-search">
        <div className="care-search-field">
          <Field label="Search SKUs by name or code">
            <input
              type="search"
              value={term}
              maxLength={80}
              placeholder="Search SKUs by name or code…"
              onChange={(e) => setTerm(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                run();
              }}
            />
          </Field>
          <Lens />
        </div>
        <div className="care-chips">
          <button
            type="button"
            className="button secondary care-apply"
            onClick={run}
            disabled={pending}
          >
            {pending ? "Searching…" : "Find SKUs"}
          </button>
          <p className="muted" aria-live="polite">
            {note}
          </p>
        </div>
      </div>
      {rows.map((row, index) => (
        <fieldset key={row.key} className="care-line-editor">
          {index > 0 && <legend>{`SKU line ${index + 1}`}</legend>}
          <div className="care-line-grid" data-cols="trade">
            <Field label={line("Variant", index)}>
              <select name="variantId" defaultValue="" required>
                <option value="" disabled>
                  Choose…
                </option>
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label={
                index === 0
                  ? "Trade unit price (KES)"
                  : `Price for line ${index + 1} (KES)`
              }
            >
              <input name="price" type="number" step=".01" min=".01" required />
            </Field>
            <Field
              label={
                index === 0
                  ? "SKU minimum units"
                  : `Minimum for line ${index + 1}`
              }
            >
              <input
                name="minimum"
                type="number"
                min={1}
                max={10000}
                required
              />
            </Field>
          </div>
          {index > 0 && (
            <div>
              <button
                type="button"
                className="link-button"
                aria-label={`Remove line ${index + 1}`}
                onClick={() =>
                  setRows((current) => current.filter((r) => r.key !== row.key))
                }
              >
                Remove line
              </button>
            </div>
          )}
        </fieldset>
      ))}
      <div>
        <button
          type="button"
          className="button secondary"
          disabled={rows.length >= 100}
          onClick={() => {
            setRows((current) => [...current, { key: next }]);
            setNext(next + 1);
          }}
        >
          Add another SKU
        </button>
      </div>
    </div>
  );
}

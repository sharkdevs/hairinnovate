"use client";
import { useState } from "react";
import { Field, Money } from "@hair/ui";
type Choice = {
  id: string;
  name: string;
  sku: string;
  price: string;
  currency: string;
  available: number;
};
export function PosItems({ variants }: { variants: Choice[] }) {
  const [lines, set] = useState([{ key: 0, id: "", quantity: 1 }]),
    [q, search] = useState("");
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
        const v = variants.find((x) => x.id === l.id),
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
                  defaultValue={1}
                  required
                  onChange={(e) =>
                    set(
                      lines.map((x) =>
                        x.key === l.key
                          ? { ...x, quantity: Number(e.target.value) }
                          : x,
                      ),
                    )
                  }
                />
              </Field>
            </div>
            {v && (
              <p>
                Retail price: <Money amount={v.price} currency={v.currency} />{" "}
                per unit · {v.available} available across the branch.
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
                quantity: 1,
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

"use client";
import { useState } from "react";
import { Field } from "@hair/ui";

const MAX_LINES = 50;
type Row = {
  key: number;
  description: string;
  quantity: string;
  price: string;
};
const blank = (key: number): Row => ({
  key,
  description: "",
  quantity: "1",
  price: "",
});

// Line one keeps the original control labels so existing keyboard and journey paths still work.
// Values are held in state because a rejected submission resets uncontrolled form fields.
export function QuoteFields() {
  const [rows, setRows] = useState<Row[]>([blank(0)]);
  const [next, setNext] = useState(1);
  const [scope, setScope] = useState("");
  const [deposit, setDeposit] = useState("");
  const [due, setDue] = useState("");
  const change = (key: number, patch: Partial<Row>) =>
    setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  return (
    <>
      <Field label="Work scope">
        <textarea
          name="scope"
          maxLength={1500}
          required
          value={scope}
          onChange={(e) => setScope(e.target.value)}
        />
      </Field>
      <fieldset className="stack">
        <legend>Quote lines</legend>
        {rows.map((row, index) => (
          <div className="stack" key={row.key}>
            {index > 0 && (
              <div className="row between">
                <strong className="label">Line {index + 1}</strong>
                <button
                  type="button"
                  className="link-button"
                  onClick={() => setRows(rows.filter((r) => r.key !== row.key))}
                >
                  Remove line {index + 1}
                </button>
              </div>
            )}
            <Field
              label={
                index ? `Description for line ${index + 1}` : "Line description"
              }
            >
              <input
                name="lineDescription"
                maxLength={300}
                required={index === 0}
                value={row.description}
                onChange={(e) =>
                  change(row.key, { description: e.target.value })
                }
              />
            </Field>
            <div className="two">
              <Field
                label={index ? `Quantity for line ${index + 1}` : "Quantity"}
              >
                <input
                  type="number"
                  min={1}
                  max={10000}
                  name="lineQuantity"
                  required
                  value={row.quantity}
                  onChange={(e) =>
                    change(row.key, { quantity: e.target.value })
                  }
                />
              </Field>
              <Field
                label={
                  index
                    ? `Price for line ${index + 1} (KES)`
                    : "Unit price (KES)"
                }
              >
                <input
                  type="number"
                  min="0"
                  step=".01"
                  name="linePrice"
                  required={index === 0}
                  value={row.price}
                  onChange={(e) => change(row.key, { price: e.target.value })}
                />
              </Field>
            </div>
          </div>
        ))}
        {rows.length < MAX_LINES && (
          <div>
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                setRows([...rows, blank(next)]);
                setNext(next + 1);
              }}
            >
              Add another line
            </button>
          </div>
        )}
      </fieldset>
      <Field label="Agreed deposit (KES, optional)">
        <input
          type="number"
          name="deposit"
          min={0}
          step=".01"
          value={deposit}
          onChange={(e) => setDeposit(e.target.value)}
        />
      </Field>
      <Field label="Proposed due time (Nairobi, optional)">
        <input
          type="datetime-local"
          name="due"
          value={due}
          onChange={(e) => setDue(e.target.value)}
        />
      </Field>
    </>
  );
}

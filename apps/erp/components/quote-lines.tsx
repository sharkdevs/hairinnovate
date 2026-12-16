"use client";
import { useState } from "react";
import { Field } from "@hair/ui";
import { SPECIFICATION_FIELDS, type Specification } from "@/lib/specification";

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

// What a revision starts from: the latest revision, so staff amend it rather than retype it.
export type QuoteStart = {
  basedOn: number;
  scope: string;
  lines: { description: string; quantity: number; unitPrice: string }[];
  deposit: string;
  currentDue: string | null;
  specification: Specification | null;
};

// Line one keeps the original control labels so existing keyboard and journey paths still work.
// Values are held in state because a rejected submission resets uncontrolled form fields.
export function QuoteFields({ start }: { start?: QuoteStart }) {
  const [rows, setRows] = useState<Row[]>(
    start?.lines.length
      ? start.lines.map((l, key) => ({
          key,
          description: l.description,
          quantity: String(l.quantity),
          price: l.unitPrice,
        }))
      : [blank(0)],
  );
  const [next, setNext] = useState(start?.lines.length || 1);
  const [scope, setScope] = useState(start?.scope ?? "");
  const [deposit, setDeposit] = useState(start?.deposit ?? "");
  const [due, setDue] = useState("");
  const [spec, setSpec] = useState<Specification>(start?.specification ?? {});
  const change = (key: number, patch: Partial<Row>) =>
    setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  return (
    <>
      {start && <input type="hidden" name="basedOn" value={start.basedOn} />}
      <Field label="Work scope">
        <textarea
          name="scope"
          maxLength={1500}
          required
          value={scope}
          onChange={(e) => setScope(e.target.value)}
        />
      </Field>
      {start?.specification && (
        <fieldset className="care-step">
          <legend>Specification for this revision</legend>
          <input type="hidden" name="specified" value="1" />
          <p className="muted">
            Shown as it stands now. Change only what the customer has agreed to;
            clear a field to remove that preference.
          </p>
          <div className="two">
            {SPECIFICATION_FIELDS.map(({ key, label, max }) => (
              <Field key={key} label={label}>
                <input
                  name={key}
                  maxLength={max}
                  value={spec[key] ?? ""}
                  onChange={(e) =>
                    setSpec((all) => ({ ...all, [key]: e.target.value }))
                  }
                />
              </Field>
            ))}
          </div>
        </fieldset>
      )}
      <fieldset className="care-step">
        <legend>Quote lines</legend>
        {rows.map((row, index) => (
          <div className="care-line-editor" key={row.key}>
            <div className="care-line-head">
              <strong>Line {index + 1}</strong>
              {index > 0 && (
                <button
                  type="button"
                  className="link-button"
                  onClick={() => setRows(rows.filter((r) => r.key !== row.key))}
                >
                  Remove line {index + 1}
                </button>
              )}
            </div>
            <div className="care-line-grid">
              <Field
                label={
                  index
                    ? `Description for line ${index + 1}`
                    : "Line description"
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
      {start?.currentDue && (
        <p className="muted">
          Currently due {start.currentDue} (Nairobi). Leave blank to keep it.
        </p>
      )}
    </>
  );
}

"use client";

import { useState } from "react";
import { Field, Money } from "@hair/ui";
import type { availableLinks } from "@/lib/product-links";

export function OptionPicker({
  options,
}: {
  options: ReturnType<typeof availableLinks>;
}) {
  const [link, setLink] = useState("");
  const selected = options.find((option) => option.link === link);
  if (!options.length)
    return (
      <p role="status">
        No in-stock options on this page. Try another name or SKU.
      </p>
    );
  return (
    <>
      <Field label="In-stock retail option">
        <select
          value={selected?.link ?? ""}
          onChange={(event) => setLink(event.currentTarget.value)}
        >
          <option value="" disabled>
            Choose an option
          </option>
          {options.map((option) => (
            <option key={option.link} value={option.link}>
              {option.sku} · {option.name}
            </option>
          ))}
        </select>
      </Field>
      {selected && (
        <div className="care-brief">
          <h3>{selected.name}</h3>
          <p className="care-num">
            {selected.sku} ·{" "}
            <Money amount={selected.price} currency={selected.currency} />
          </p>
          {selected.description && <p>{selected.description}</p>}
          <CopyLink key={selected.link} link={selected.link} />
        </div>
      )}
    </>
  );
}

function CopyLink({ link }: { link: string }) {
  const [notice, setNotice] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setNotice("Product link copied. Nothing was sent.");
    } catch {
      setNotice("Select the link above and copy it on your device.");
    }
  }
  return (
    <>
      <Field label="Public shop link">
        <textarea
          readOnly
          value={link}
          onFocus={(event) => event.currentTarget.select()}
        />
      </Field>
      <div>
        <button className="button secondary" type="button" onClick={copy}>
          Copy product link
        </button>
      </div>
      {notice && <p role="status">{notice}</p>}
    </>
  );
}

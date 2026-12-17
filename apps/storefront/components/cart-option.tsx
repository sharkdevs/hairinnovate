"use client";

import { useEffect, useId, useRef, useState } from "react";
import { moneyText, stockText, type OptionChoice } from "@/lib/option-label";

/**
 * A cart line's option list. Labels stay short so a phone shows them whole; the option picked is described in full
 * beside the list, with its own price and stock, before the shopper presses Change option. The list, the option
 * sent and that description always agree.
 */
export function CartOption({
  sku,
  current,
  options,
}: {
  sku: string;
  current: string;
  options: (OptionChoice & { label: string; short: string })[];
}) {
  const [choice, setChoice] = useState(current);
  const list = useRef<HTMLSelectElement>(null);
  const id = useId();
  useEffect(() => {
    const form = list.current?.form;
    if (!form) return;
    // React resets the form after a refused change, which would drop the list to its first option while this
    // description kept the refused one. The line keeps its option, so the list and description return to it.
    const back = (e: Event) => {
      e.preventDefault();
      setChoice(current);
    };
    form.addEventListener("reset", back);
    return () => form.removeEventListener("reset", back);
  }, [current]);
  // A choice that has sold out since it was picked can't be sent, so the list shows the line's own option instead.
  const picked = options.find((o) => o.id === choice);
  const shown =
    picked && (picked.id === current || picked.available > 0)
      ? choice
      : current;
  const chosen = options.find((o) => o.id === shown);
  return (
    <div className="field">
      <label htmlFor={id}>
        Option<span className="sr-only"> for {sku}</span>
      </label>
      <select
        ref={list}
        id={id}
        name="toVariantId"
        value={shown}
        onChange={(e) => setChoice(e.target.value)}
        aria-describedby={`${id}-chosen`}
      >
        {options.map((o) => (
          <option
            key={o.id}
            value={o.id}
            disabled={o.id !== current && o.available < 1}
          >
            {o.short}
            {o.id === current
              ? " · in your cart"
              : o.available < 1
                ? " · sold out"
                : ""}
          </option>
        ))}
      </select>
      {chosen && (
        <p className="quick-choice" id={`${id}-chosen`}>
          <span className="sr-only">{chosen.label}: </span>
          <strong>{moneyText(chosen.price, chosen.currency)} each</strong>
          <span className={chosen.available > 0 ? "stock" : "stock sold-out"}>
            {stockText(chosen.available)}
          </span>
        </p>
      )}
    </div>
  );
}

"use client";

import { useActionState, useId, useState } from "react";
import { addToCart } from "@/lib/cart-actions";
import { moneyText, stockText, type OptionChoice } from "@/lib/option-label";
import { AddButton, AddFeedback, useJustAdded } from "./add-feedback";

type Choice = OptionChoice & { label: string; short: string };

/**
 * One-click add from a product card. The option it adds is always on show with its own price and stock: the
 * only option, or the selected entry of a short option list that starts on the option the card's price
 * describes. Another option is one selection away, without opening the product.
 */
export function QuickAdd({
  name,
  options,
  initial,
  counted,
}: {
  name: string;
  options: Choice[];
  initial: string;
  /** The date of the stock count behind these numbers, when they aren't live. */
  counted?: string;
}) {
  const [choice, setChoice] = useState(initial);
  const [state, dispatch] = useActionState(addToCart, {});
  const added = useJustAdded(state, choice);
  const id = useId();
  const option = options.find((o) => o.id === choice);
  return (
    // React resets a form after its action, which would drop the list to its first option while the price, stock
    // and the next add still describe the chosen one. Cancelling the reset keeps all of them on the shopper's choice.
    <form
      action={dispatch}
      className="quick-add"
      onReset={(e) => e.preventDefault()}
    >
      <input type="hidden" name="quantity" value="1" />
      {options.length > 1 ? (
        <div className="quick-option">
          <label htmlFor={id}>
            Option<span className="sr-only"> for {name}</span>
          </label>
          <select
            id={id}
            name="variantId"
            value={choice}
            onChange={(e) => setChoice(e.target.value)}
            aria-describedby={`${id}-chosen`}
            required
          >
            {options.map((o) => (
              <option key={o.id} value={o.id} disabled={o.available < 1}>
                {o.short}
                {o.available < 1 ? " · sold out" : ""}
              </option>
            ))}
          </select>
        </div>
      ) : (
        <>
          <input type="hidden" name="variantId" value={choice} />
          <p className="quick-option-fixed">
            <span className="sr-only">Option: </span>
            {option?.short}
          </p>
        </>
      )}
      {/* A single option's price and stock are already on the card; a choice shows the selected one's here. */}
      {option && options.length > 1 && (
        <p className="quick-choice" id={`${id}-chosen`}>
          <strong>{moneyText(option.price, option.currency)}</strong>
          <span className={option.available > 0 ? "stock" : "stock sold-out"}>
            {stockText(option.available, counted)}
          </span>
        </p>
      )}
      <AddButton
        className="button quick-add-button"
        icon
        added={added}
        disabled={!option || option.available < 1}
        item={option && `${name}, ${option.label}`}
      />
      <AddFeedback state={state} current={choice} compact />
    </form>
  );
}

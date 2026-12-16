import { stockIssues, stockMessage } from "./bag-review";

type Reread = Parameters<typeof stockIssues>[0] & {
  submitted?: boolean;
  unavailableItems?: unknown[];
};

export const alreadySubmitted =
  "An order was already created from this cart, perhaps in another tab or by an earlier attempt, so this attempt didn’t place another. Use Check your order with exactly the details you used then, or open it from Track your order. If you’re unsure, contact the team before ordering these items again.";

/** Copy for checking a bag that already has an order. A check never places one, so none of it mentions ordering again. */
export const checkMessages = {
  invalid:
    "Complete the highlighted details to look up this cart’s order. Nothing was sent.",
  notOpen:
    "This device no longer has the cart that was ordered, so nothing was sent. If the order opened in another tab, use Track your order; otherwise contact the team.",
  changed:
    "The cart on this device has changed since this page loaded. This check wasn’t sent and didn’t change your current cart. To find the earlier order, use Track your order or contact the team.",
  unchecked:
    "We couldn’t check the cart on this device just now, so nothing was sent. Try again in a moment, or use Track your order.",
  unknown:
    "We couldn’t confirm the result of this check. This cart can’t be ordered twice, so nothing new was placed. Try the check once more in a moment, or use Track your order.",
};

export function checkBag(
  original: string,
  current: { id: string; submitted?: boolean } | null,
) {
  if (!current) return checkMessages.notOpen;
  if (current.id !== original || !current.submitted)
    return checkMessages.changed;
}

/** A check that didn't match. After a second miss, stop offering checks: the exact review may no longer be recoverable. */
export function checkMiss(misses: number) {
  return misses < 2
    ? {
        error:
          "These details don’t match the order already made from this cart. Checking never places another order. Look for a typo and try once more. If they’re right, this cart’s prices or options may have changed since it was ordered, so it can’t be matched here: use Track your order or contact the team.",
        closed: false,
      }
    : {
        error:
          "These details still don’t match the order already made from this cart, so it can’t be shown here, perhaps because its prices or options have changed since. Open it from Track your order with its reference and private access code, or contact the team. Checking never places another order.",
        closed: true,
      };
}

/** No bag on this device: the API was not called, so this attempt placed nothing. */
export const bagNotOpen =
  "This cart is no longer open on this device, so this attempt didn’t place an order. If you placed one in another tab or window, check Track your order before ordering again. Otherwise, return to the shop to start a new cart.";

/** The request may have committed before the response was lost. Only an exact retry is safe. */
export const unknownOutcome =
  "We couldn’t confirm whether your order was placed. Don’t start a new cart or change these details: send them once more to check. The same cart can’t be ordered twice. If the order went through, this usually shows it, but if this cart’s prices or options have changed since, it may not be matched here: use Track your order or contact the team.";

/**
 * Explains a rejected (409) checkout from a fresh read of the bag. A 409 placed nothing, but only a
 * bag with no order may be described as unordered; an unreadable bag is reported as unchecked.
 */
export function conflictOutcome(current: Reread | null) {
  if (!current)
    return "This attempt didn’t place an order, but we couldn’t check whether an earlier one did. Don’t order again yet: open your cart to see its current status.";
  if (current.submitted) return alreadySubmitted;
  const [short] = stockIssues(current);
  if (current.unavailableItems?.length)
    return "An item in your cart is no longer available. Nothing was ordered and your cart is saved: review it to remove that item.";
  if (short)
    return `Stock changed while you were checking out. ${stockMessage(short)} Nothing was ordered: review your updated cart.`;
  if (current.tradeIssues?.length)
    return "Your trade quote changed. Nothing was ordered: review the updated cart and trade quote.";
  return "Your cart, prices or fulfilment terms changed since this page loaded. Nothing was ordered. Review the updated cart and confirm the new total again.";
}

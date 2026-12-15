import { stockIssues, stockMessage } from "./bag-review";

type Reread = Parameters<typeof stockIssues>[0] & {
  submitted?: boolean;
  unavailableItems?: unknown[];
};

export const alreadySubmitted =
  "An order was already created from this bag, perhaps in another tab or by an earlier attempt, so this attempt didn’t place another. Use Check your order with exactly the details you used then, or open it from Track your order. If you’re unsure, contact the team before ordering these items again.";

/** Copy for checking a bag that already has an order. A check never places one, so none of it mentions ordering again. */
export const checkMessages = {
  invalid:
    "Complete the highlighted details to look up this bag’s order. Nothing was sent.",
  notOpen:
    "This device no longer has the bag that was ordered, so nothing was sent. If the order opened in another tab, use Track your order; otherwise contact the team.",
  changed:
    "The bag on this device has changed since this page loaded. This check wasn’t sent and didn’t change your current bag. To find the earlier order, use Track your order or contact the team.",
  unchecked:
    "We couldn’t check the bag on this device just now, so nothing was sent. Try again in a moment, or use Track your order.",
  unknown:
    "We couldn’t confirm the result of this check. This bag can’t be ordered twice, so nothing new was placed. Try the check once more in a moment, or use Track your order.",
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
          "These details don’t match the order already made from this bag. Checking never places another order. Look for a typo and try once more. If they’re right, this bag’s prices or options may have changed since it was ordered, so it can’t be matched here: use Track your order or contact the team.",
        closed: false,
      }
    : {
        error:
          "These details still don’t match the order already made from this bag, so it can’t be shown here, perhaps because its prices or options have changed since. Open it from Track your order with its reference and private access code, or contact the team. Checking never places another order.",
        closed: true,
      };
}

/** No bag on this device: the API was not called, so this attempt placed nothing. */
export const bagNotOpen =
  "This bag is no longer open on this device, so this attempt didn’t place an order. If you placed one in another tab or window, check Track your order before ordering again. Otherwise, return to the shop to start a new bag.";

/** The request may have committed before the response was lost. Only an exact retry is safe. */
export const unknownOutcome =
  "We couldn’t confirm whether your order was placed. Don’t start a new bag or change these details: send them once more to check. The same bag can’t be ordered twice. If the order went through, this usually shows it, but if this bag’s prices or options have changed since, it may not be matched here: use Track your order or contact the team.";

/**
 * Explains a rejected (409) checkout from a fresh read of the bag. A 409 placed nothing, but only a
 * bag with no order may be described as unordered; an unreadable bag is reported as unchecked.
 */
export function conflictOutcome(current: Reread | null) {
  if (!current)
    return "This attempt didn’t place an order, but we couldn’t check whether an earlier one did. Don’t order again yet: open your bag to see its current status.";
  if (current.submitted) return alreadySubmitted;
  const [short] = stockIssues(current);
  if (current.unavailableItems?.length)
    return "An item in your bag is no longer available. Nothing was ordered and your bag is saved: review it to remove that item.";
  if (short)
    return `Stock changed while you were checking out. ${stockMessage(short)} Nothing was ordered: review your updated bag.`;
  if (current.tradeIssues?.length)
    return "Your trade quote changed. Nothing was ordered: review the updated bag and trade quote.";
  return "Your bag, prices or fulfilment terms changed since this page loaded. Nothing was ordered. Review the updated bag and confirm the new total again.";
}

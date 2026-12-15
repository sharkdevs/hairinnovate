import { stockIssues, stockMessage } from "./bag-review";

type Reread = Parameters<typeof stockIssues>[0] & {
  submitted?: boolean;
  unavailableItems?: unknown[];
};

export const alreadySubmitted =
  "An order was already created from this bag, perhaps in another tab or by an earlier attempt, so this attempt didn’t place another. To see that order, send exactly the same details you used then, or open it from Track your order. If you’re unsure, contact the team before ordering these items again.";

/** No bag on this device: the API was not called, so this attempt placed nothing. */
export const bagNotOpen =
  "This bag is no longer open on this device, so this attempt didn’t place an order. If you placed one in another tab or window, check Track your order before ordering again. Otherwise, return to the shop to start a new bag.";

/** The request may have committed before the response was lost. Only an exact retry is safe. */
export const unknownOutcome =
  "We couldn’t confirm whether your order was placed. Don’t start a new bag or change these details: send them once more to check. If the order went through, you’ll see it, and the same bag can’t be ordered twice.";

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

// How a failed Record payment (an additional cash tender on a counter order) should read to staff.
// The order page keeps one form key until it re-renders, and the API records a tender together with
// that key (commerce `once`): an exact resubmission returns the recorded payment instead of adding
// cash, and changed details are refused only after a payment from this form was recorded. A new form
// has a new key, so an amount that still fits the balance would be recorded again: unless the API
// states that this attempt rolled back, staff must check before using another form.
const reusedKey = "Conflicting idempotency key";
// Conflicts the tender path states after `once` has checked this form's key, so this attempt saved
// nothing and no earlier attempt from the form was recorded. A generic database conflict ("Conflicting
// record or concurrent change") can end an attempt before or during that check, so it says nothing
// about an earlier request and stays unconfirmed.
const rolledBack = new Set([
  "Order is not awaiting a branch balance payment",
  "Refund review pending",
]);

export const tenderAlreadyRecorded =
  "A payment was already recorded from this form, so this changed amount was not saved. This is not a failed payment: do not take or record more cash for it. Check this order's Payments, and View receipt → Since issue, for the recorded amount and the balance still due. To record a further payment, reload the order and use its new form.";
export const tenderUnconfirmed =
  "The register could not confirm this payment. Do not take more cash or record it on another form. Keep this form open and, in a separate tab, check this order's Payments and View receipt → Since issue. Only if the payment is not there, enter the same amount here, confirm and choose Record payment again: a payment already recorded from this form then opens instead of being added twice.";
export const tenderNotRecorded =
  "This payment was not recorded: the order cannot take it now, for example because it is already settled or a refund is under review. Reload the order and check its balance and Payments before recording cash.";

export function tenderFailure(status: number, reason?: string) {
  if (status === 409) {
    if (reason === reusedKey) return tenderAlreadyRecorded;
    return reason && rolledBack.has(reason)
      ? tenderNotRecorded
      : tenderUnconfirmed;
  }
  return status >= 500 ? tenderUnconfirmed : undefined;
}

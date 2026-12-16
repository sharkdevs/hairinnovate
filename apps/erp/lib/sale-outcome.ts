// How a register sale that did not return an order should read to staff. The API commits a sale and
// its idempotency record together (commerce `once`), so the same form key refuses different details
// only after its sale was recorded; an exact retry returns that sale instead of recording another.
// The register waits 12 s for a reply (api.ts) while a sale may still commit later, so no reply, a
// server error or an unrecognised conflict never reads as "not recorded".
const reusedKey = "Conflicting idempotency key";

// Conflicts the sale command states before it commits anything (commerce pos.ts, checkout.ts priceLines,
// shared.ts boundedMoney and the inventory ledger). Any other 409, such as a generic database conflict,
// is unknown to the register.
const notRecorded = new Set([
  "Basket pricing changed. Review the current quote before recording the sale.",
  "Not enough available stock at this location.",
  "Insufficient stock at location",
  "Insufficient stock or stock limit exceeded",
  "The tender exceeds the basket total.",
  "Enter the test cash tender.",
  "Trade orders require full approved pricing and settlement",
  "Trade orders require full approved pricing and settlement.",
  "Trade minimum not met",
  "An item is no longer available",
  "Variant price is unavailable for pilot sales",
  "Amount outside allowed range",
]);

const checkOrders =
  "Keep this register open and check Orders (newest first) in another tab for the sale and its original receipt.";
export const saleNotRecorded =
  "Sale not recorded. Refresh the quote and review pricing, stock and tender.";
export const saleAlreadyRecorded = `Sale already recorded from this register form; these changed details were not saved. Do not take or record the payment again. ${checkOrders} To open that sale here, restore its original details, confirm again and choose Record sale. To start a different sale, reload the register.`;
export const saleUnconfirmed = `The register could not confirm this sale. Do not take or record the payment again yet. ${checkOrders} If it is not there, confirm again and choose Record sale without changing anything: a sale already recorded then opens here instead of being recorded twice.`;

export function saleFailure(status: number, reason?: string) {
  if (status === 409) {
    if (reason === reusedKey) return saleAlreadyRecorded;
    return reason && notRecorded.has(reason)
      ? saleNotRecorded
      : saleUnconfirmed;
  }
  return status >= 500 ? saleUnconfirmed : undefined;
}

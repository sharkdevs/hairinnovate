// How a register sale that did not return an order should read to staff. The API commits a sale and
// its idempotency record together (commerce `once`), so the same form key refuses different details
// only after its sale was recorded; an exact retry returns that sale instead of recording another.
const reusedKey = "Conflicting idempotency key";

// Before a sale the API may wait up to 10 s for a pooled connection (Prisma's default) to authenticate,
// then 5 s to start and 30 s to run the sale transaction (commerceTx). Waiting longer confirms a slow
// sale that commits instead of reporting it as unknown.
export const saleWait = 60_000;

export const saleNotRecorded =
  "Sale not recorded. Refresh the quote and review pricing, stock and tender.";
export const saleAlreadyRecorded =
  "Sale already recorded from this register form; these details were not saved. Do not take or record the payment again. Find the sale in Orders (newest first) and check its original receipt. To start a different sale, reload the register.";
export const saleUnconfirmed =
  "The register could not confirm this sale. Do not take or record the payment again yet. Check Orders (newest first) and the original receipt. If the sale is not there, choose Record sale again without changes: a recorded sale then opens instead of being recorded twice.";

export function saleFailure(status: number, reason?: string) {
  if (status === 409) {
    if (reason === reusedKey) return saleAlreadyRecorded;
    // A stated pricing, stock or concurrency conflict rolled this attempt back.
    return reason ? saleNotRecorded : saleUnconfirmed;
  }
  return status >= 500 ? saleUnconfirmed : undefined;
}

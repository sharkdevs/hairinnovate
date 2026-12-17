import { createHash } from "node:crypto";

// A shared register keeps one browser and one staff cookie, so the next cashier's sign-in also applies
// to forms the previous cashier left open. The API records a sale or payment under the signed-in actor
// and replays a form's key only for that actor (commerce `once`), so such a form would record a fresh
// sale or payment under the next cashier. The register and balance-payment forms therefore carry a mark
// of the staff member and branch that opened them, and their actions send nothing unless the current
// sign-in matches it. Other shared-desk forms that record work under the signed-in actor do the same:
// staff accounts, access and role, goods receipts, customer consent, and service settlement and handover.
// A form left open at a shift change is then never recorded as the next colleague's work. This is a
// counter safeguard, not authorization: the API still checks the current sign-in, permission and branch.
type SignIn = { id: string; branchId: string };

export const SIGN_IN_FIELD = "openedBy";

// A digest, so the page carries no raw staff or branch identifier.
export function openedBy(u: SignIn) {
  return createHash("sha256")
    .update(`${u.id}:${u.branchId}`)
    .digest("base64url");
}

export function sameSignIn(f: FormData, u: SignIn) {
  const mark = f.get(SIGN_IN_FIELD);
  return typeof mark === "string" && mark === openedBy(u);
}

export const saleSignInChanged =
  "This register form was opened under a different staff sign-in or branch, so this sale was not sent. Stop: do not take or record the payment again. In another tab, check Orders (newest first) for a sale already recorded from this register and its original receipt. Only after that check, reload the register to record a sale under your own sign-in.";
export const tenderSignInChanged =
  "This payment form was opened under a different staff sign-in or branch, so this payment was not sent. Stop: do not take or record cash for it again. In another tab, check this order's Payments and View receipt → Since issue for a payment already recorded and the balance still due. Only after that check, reload this order to record a payment under your own sign-in.";
export const roleSignInChanged =
  "This role form was opened under a different staff sign-in or branch, so no role change was sent. Reload Staff access and check this person's current role before changing it under your own sign-in.";
export const accessSignInChanged =
  "This access form was opened under a different staff sign-in or branch, so no access change was sent. Reload Staff access and check whether this person can sign in now, then change it under your own sign-in only if it is still needed.";
export const accountSignInChanged =
  "This new account form was opened under a different staff sign-in or branch, so no account was created. Reload Staff access and search for this email, in case the account already exists, before creating it under your own sign-in.";
export const receiptSignInChanged =
  "This goods receipt form was opened under a different staff sign-in or branch, so this receipt was not posted. Do not post the delivery again yet: reload, check Receipt history for this supplier and delivery reference and any purchase order's outstanding units, then post it under your own sign-in only if it is not already recorded.";
export const consentSignInChanged =
  "This consent form was opened under a different staff sign-in or branch, so this decision was not saved. Reload the customer profile and check the latest entry in Consent history before recording the customer's decision under your own sign-in.";
export const settlementSignInChanged =
  "This settlement form was opened under a different staff sign-in or branch, so this settlement was not recorded. Stop: do not take payment again. Reload the job card and check Recorded payments against the approved total before recording a settlement under your own sign-in.";
export const handoverSignInChanged =
  "This handover form was opened under a different staff sign-in or branch, so the handover was not recorded. Reload the job card and check its current status before verifying the collector under your own sign-in.";

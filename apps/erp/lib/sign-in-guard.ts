import { createHash } from "node:crypto";

// A shared register keeps one browser and one staff cookie, so the next cashier's sign-in also applies
// to forms the previous cashier left open. The API records a sale or payment under the signed-in actor
// and replays a form's key only for that actor (commerce `once`), so such a form would record a fresh
// sale or payment under the next cashier. The register and balance-payment forms therefore carry a mark
// of the staff member and branch that opened them, and their actions send nothing unless the current
// sign-in matches it. The staff role form does the same, so a correction one administrator prepared is
// never recorded under another's sign-in. This is a counter safeguard, not authorization: the API still
// checks the current sign-in, permission and branch.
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

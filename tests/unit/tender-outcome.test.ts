import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  tenderAlreadyRecorded,
  tenderFailure,
  tenderNotRecorded,
  tenderUnconfirmed,
} from "../../apps/erp/lib/tender-outcome";

test("a balance payment reads as not recorded only for a stated rollback; any other conflict or no reply stays unconfirmed", () => {
  assert.equal(
    tenderFailure(409, "Conflicting idempotency key"),
    tenderAlreadyRecorded,
  );
  for (const reason of [
    "Order is not awaiting a branch balance payment",
    "Refund review pending",
  ])
    assert.equal(tenderFailure(409, reason), tenderNotRecorded);
  for (const reason of [
    undefined,
    "",
    // A generic database conflict can end an attempt before its key is checked, so it does not say
    // whether an earlier request from the same form posted.
    "Conflicting record or concurrent change",
    "Conflict",
    "Conflicting idempotency key ",
    "order is not awaiting a branch balance payment",
    "Tender exceeds the outstanding balance or is zero",
  ])
    assert.equal(tenderFailure(409, reason), tenderUnconfirmed);
  for (const status of [500, 502, 503, 504])
    assert.equal(
      tenderFailure(status, "Internal server error"),
      tenderUnconfirmed,
    );
  for (const status of [400, 401, 403, 404, 429])
    assert.equal(tenderFailure(status, "Any stated reason"), undefined);
});

test("unconfirmed and already-recorded payments never send staff to a new form for the same cash", () => {
  assert.doesNotMatch(tenderUnconfirmed, /refresh|reload/i);
  assert.match(
    tenderUnconfirmed,
    /Do not take more cash.*Keep this form open.*Payments.*Since issue.*same amount here, confirm/,
  );
  assert.match(
    tenderAlreadyRecorded,
    /already recorded.*not a failed payment.*do not take or record more cash/,
  );
  assert.doesNotMatch(tenderAlreadyRecorded, /refresh/i);
});

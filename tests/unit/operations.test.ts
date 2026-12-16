import assert from "node:assert/strict";
import test from "node:test";
import { canChangeStatus } from "../../apps/api/src/operations/rules";
import { canonicalPhone } from "../../packages/shared";

test("equivalent Kenyan phone formats resolve to one CRM identity", () => {
  for (const phone of ["0712 345 678", "+254 712-345-678", "254712345678"]) {
    assert.equal(canonicalPhone(phone), "+254712345678");
  }
  assert.equal(canonicalPhone("0112 345 678"), "+254112345678");
  assert.equal(canonicalPhone("+44 7700 900123"), "+447700900123");
  assert.equal(canonicalPhone("0712 ext 345678"), null);
});

test("generic status control cannot manufacture an approval, QC pass or handover", () => {
  assert.equal(canChangeStatus("RECEIVED", "ASSESSMENT", null), true);
  assert.equal(
    canChangeStatus("AWAITING_CUSTOMER_APPROVAL", "APPROVED", null),
    false,
  );
  assert.equal(
    canChangeStatus("QUALITY_CHECK", "READY_FOR_COLLECTION", null),
    false,
  );
  assert.equal(
    canChangeStatus("READY_FOR_COLLECTION", "COMPLETED", null),
    false,
  );
  assert.equal(canChangeStatus("COMPLETED", "ON_HOLD", null), false);
});

test("hold resumes only to the status it interrupted", () => {
  assert.equal(canChangeStatus("ON_HOLD", "IN_PROGRESS", "ASSESSMENT"), false);
  assert.equal(canChangeStatus("ON_HOLD", "ASSESSMENT", "ASSESSMENT"), true);
  assert.equal(canChangeStatus("ON_HOLD", "APPROVED", "APPROVED"), true);
});

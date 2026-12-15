import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  openedBy,
  sameSignIn,
  SIGN_IN_FIELD,
} from "../../apps/erp/lib/sign-in-guard";

const cashierA = {
    id: "00000000-0000-4000-8000-00000000000a",
    branchId: "00000000-0000-4000-8000-0000000000b1",
  },
  cashierB = { ...cashierA, id: "00000000-0000-4000-8000-00000000000b" };
const form = (value?: string) => {
  const f = new FormData();
  if (value !== undefined) f.set(SIGN_IN_FIELD, value);
  return f;
};

test("a register or balance-payment form posts only for the sign-in and branch that opened it", () => {
  const mark = openedBy(cashierA);
  assert.equal(sameSignIn(form(mark), cashierA), true);
  assert.equal(sameSignIn(form(mark), cashierB), false);
  assert.equal(
    sameSignIn(form(mark), {
      ...cashierA,
      branchId: "00000000-0000-4000-8000-0000000000b2",
    }),
    false,
  );
  for (const f of [form(), form(""), form(`${mark} `), form(cashierA.id)])
    assert.equal(sameSignIn(f, cashierA), false);
  const file = new FormData();
  file.set(SIGN_IN_FIELD, new Blob([mark]));
  assert.equal(sameSignIn(file, cashierA), false);
});

test("the opening sign-in mark keeps staff and branch identifiers out of the page", () => {
  const mark = openedBy(cashierA);
  assert.equal(mark.includes(cashierA.id), false);
  assert.equal(mark.includes(cashierA.branchId), false);
  assert.notEqual(mark, openedBy(cashierB));
});

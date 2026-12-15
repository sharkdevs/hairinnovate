import { strict as assert } from "node:assert";
import { test } from "node:test";
import { canonicalPhone } from "@hair/shared";
import {
  hashPassword,
  verifyPassword,
  validTotpStep,
} from "../../apps/api/src/auth/password";
import { roles } from "../../apps/api/src/auth/roles";
import { assertTestEnvironment } from "../../scripts/test-environment";

test("the same Kenyan contact is recognised across web, branch and assisted channels", () => {
  for (const input of ["0712 345 678", "+254-712-345-678", "254712345678"])
    assert.equal(canonicalPhone(input), "+254712345678");
  assert.equal(canonicalPhone("254 invalid"), null);
  assert.equal(canonicalPhone("+1 (202) 555-0101"), "+12025550101");
});
test("credential hashes are salted per staff member", async () => {
  const first = await hashPassword("isolated test input");
  assert.notEqual(first, await hashPassword("isolated test input"));
  assert.equal(await verifyPassword("isolated test input", first), true);
  assert.equal(await verifyPassword("not the credential", first), false);
});
test("sales cannot adjust stock, read costs, approve credit or refund payments", () => {
  assert.ok(roles.sales.includes("sales.create"));
  for (const forbidden of [
    "inventory.adjust",
    "cost.read",
    "credit.approve",
    "payments.refund",
    "prices.edit",
  ])
    assert.ok(!roles.sales.includes(forbidden));
});
test("privileged authenticator verifies the RFC 6238 SHA-1 vector and rejects a stale step", () => {
  const example = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
  assert.equal(validTotpStep(example, "287082", 59000), 1n);
  assert.equal(validTotpStep(example, "287082", 150000), null);
  assert.equal(validTotpStep("", "287082", 59000), null);
});
test("verification refuses external or mutable test targets before migration or credential submission", () => {
  const env = {
    APP_ENV: "test",
    DATABASE_URL: "postgresql://hair@127.0.0.1:55433/hair_test",
  };
  assert.doesNotThrow(() => assertTestEnvironment(env));
  for (const override of [
    { DATABASE_URL: "postgresql://hair@db.invalid/hair_test" },
    { DATABASE_URL: "postgresql://127.0.0.1/hair_local" },
    { ERP_URL: "https://shop.invalid" },
    { API_BASE_URL: "http://localhost:9000" },
  ]) {
    assert.throws(() => assertTestEnvironment({ ...env, ...override }));
  }
});

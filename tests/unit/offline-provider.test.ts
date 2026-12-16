import { strict as assert } from "node:assert";
import { test } from "node:test";
import { operatorCommand } from "../../scripts/offline-provider";

const reference = `HI-${"a".repeat(24)}`;
const env = {
  APP_ENV: "local",
  DATABASE_URL: "postgresql://hair@127.0.0.1:55432/hair_local",
  API_BASE_URL: "http://127.0.0.1:4100/api/v1",
};

test("operator accepts only an existing-order reference and an explicit simulator outcome", () => {
  assert.deepEqual(operatorCommand(env, [reference, "fail"]), {
    reference,
    status: "FAILED",
  });
  assert.equal(
    operatorCommand(env, [reference, "succeed"]).status,
    "SUCCEEDED",
  );
  for (const args of [
    [],
    [reference],
    ["unknown", "succeed"],
    [reference, "refund"],
    [reference, "succeed", "50"],
  ])
    assert.throws(() => operatorCommand(env, args));
});

test("operator refuses automated tests, production, remote targets and endpoint overrides", () => {
  for (const overrides of [
    { NODE_ENV: "production" },
    { APP_ENV: "test" },
    { DATABASE_URL: "postgresql://hair@127.0.0.1:55433/hair_test" },
    { DATABASE_URL: "postgresql://db.example.test/hair_local" },
    { DATABASE_URL: `${env.DATABASE_URL}?host=db.example.test` },
    { API_BASE_URL: "https://checkout.example.test/api/v1" },
    { API_BASE_URL: "http://127.0.0.1:4100/other" },
  ])
    assert.throws(() =>
      operatorCommand({ ...env, ...overrides }, [reference, "succeed"]),
    );
});

const preview = "postgresql://hair@127.0.0.1:55432/hair_merchant";

test("operator also settles the separate local merchant preview database", () => {
  for (const DATABASE_URL of [
    preview,
    "postgres://hair@localhost:55432/hair_merchant",
    "postgresql://hair@[::1]:55432/hair_merchant",
  ])
    assert.deepEqual(
      operatorCommand({ ...env, DATABASE_URL }, [reference, "succeed"]),
      { reference, status: "SUCCEEDED" },
    );
  for (const args of [[reference], [reference, "refund"], ["unknown", "fail"]])
    assert.throws(() =>
      operatorCommand({ ...env, DATABASE_URL: preview }, args),
    );
});

test("operator refuses the merchant preview name on any other target, environment or endpoint", () => {
  for (const overrides of [
    { NODE_ENV: "production" },
    { APP_ENV: "test" },
    { APP_ENV: "staging" },
    { API_BASE_URL: "https://checkout.example.test/api/v1" },
    { DATABASE_URL: "postgresql://hair@db.example.test/hair_merchant" },
    { DATABASE_URL: "postgresql://hair@127.0.0.2:55432/hair_merchant" },
    { DATABASE_URL: `${preview}?host=db.example.test` },
    { DATABASE_URL: `${preview}#hair_local` },
    { DATABASE_URL: "mysql://hair@127.0.0.1:3306/hair_merchant" },
    { DATABASE_URL: "postgresql://hair@127.0.0.1:55432/hair_merchant_copy" },
    { DATABASE_URL: "postgresql://hair@127.0.0.1:55432/hair_merchant/" },
    { DATABASE_URL: "postgresql://hair@127.0.0.1:55432/HAIR_MERCHANT" },
    { DATABASE_URL: "postgresql://hair@127.0.0.1:55432/hair%5Fmerchant" },
    { DATABASE_URL: "postgresql://hair@127.0.0.1:55432/merchant" },
    { DATABASE_URL: "postgresql://hair@127.0.0.1:55432/hair_production" },
    { DATABASE_URL: "hair_merchant" },
    { DATABASE_URL: "" },
    { DATABASE_URL: undefined },
  ])
    assert.throws(
      () =>
        operatorCommand({ ...env, DATABASE_URL: preview, ...overrides }, [
          reference,
          "succeed",
        ]),
      /hair_local or hair_merchant/,
    );
});

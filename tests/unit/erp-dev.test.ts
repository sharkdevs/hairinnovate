import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

const shop = "http://127.0.0.1:3927";
const local = `APP_ENV=local
STOREFRONT_URL="${shop}"
DATABASE_URL=synthetic
COMMERCE_TEST_CALLBACK_SECRET=synthetic
SEED_PASSWORD=synthetic
OTHER_SETTING=synthetic`;

function launch(
  rootEnv?: string,
  env: NodeJS.ProcessEnv = {},
  erpEnv?: string,
) {
  const root = mkdtempSync(join(tmpdir(), "erp-dev-"));
  const cwd = join(root, "apps", "erp");
  try {
    mkdirSync(cwd, { recursive: true });
    if (rootEnv !== undefined) writeFileSync(join(root, ".env"), rootEnv);
    if (erpEnv !== undefined)
      writeFileSync(join(cwd, ".env.development.local"), erpEnv);
    const output = execFileSync(
      process.execPath,
      [
        resolve("scripts", "erp-dev.mjs"),
        "-e",
        `console.log(JSON.stringify({
          mode: process.env.APP_ENV,
          shop: process.env.STOREFRONT_URL,
          leaked: Object.values(process.env).includes("synthetic"),
        }))`,
      ],
      { cwd, env, encoding: "utf8" },
    );
    return JSON.parse(output);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test("ERP dev forwards only the local mode and validated shop from root", () => {
  assert.deepEqual(launch(local), { mode: "local", shop, leaked: false });
  for (const source of [
    undefined,
    `STOREFRONT_URL=${shop}`,
    `APP_ENV=test\nSTOREFRONT_URL=${shop}`,
  ])
    assert.deepEqual(launch(source), { leaked: false });
  assert.deepEqual(launch(local.replace(shop, `${shop}?ref=x`)), {
    mode: "local",
    leaked: false,
  });
});

test("ERP dev leaves explicit shell and Next settings in control", () => {
  for (const value of ["", "http://localhost:3958"])
    assert.deepEqual(launch(local, { STOREFRONT_URL: value }), {
      mode: "local",
      shop: value,
      leaked: false,
    });
  assert.deepEqual(launch(local, { APP_ENV: "staging" }), {
    mode: "staging",
    leaked: false,
  });
  assert.deepEqual(launch(local, { NODE_ENV: "production" }), {
    leaked: false,
  });
  assert.deepEqual(launch(local, {}, "STOREFRONT_URL=invalid"), {
    mode: "local",
    leaked: false,
  });
  assert.deepEqual(launch(local, {}, "APP_ENV=test"), { leaked: false });
});

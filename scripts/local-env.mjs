import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
const secret = () => randomBytes(32).toString("base64url");
const password = secret();
const testing = process.argv.includes("--test");
const target = testing ? ".env.test" : ".env";
await writeFile(
  target,
  [
    `APP_ENV=${testing ? "test" : "local"}`,
    `POSTGRES_PASSWORD=${password}`,
    `DATABASE_URL=postgresql://hair:${password}@127.0.0.1:${testing ? 55433 : 55432}/${testing ? "hair_test" : "hair_local"}`,
    `SEED_PASSWORD=${secret()}`,
    "API_BASE_URL=http://127.0.0.1:4100/api/v1",
    "STOREFRONT_URL=http://127.0.0.1:3100",
    `COMMERCE_TEST_CALLBACK_SECRET=${secret()}`,
    "NEXT_TELEMETRY_DISABLED=1",
    "",
  ].join("\n"),
  { flag: "wx", mode: 0o600 },
);
console.log(
  `Created ${target} with isolated credentials. Existing files are never overwritten.`,
);

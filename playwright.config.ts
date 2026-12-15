import { defineConfig, devices } from "@playwright/test";
import { existsSync } from "node:fs";
import { assertTestEnvironment } from "./scripts/test-environment";
if (existsSync(".env.test")) process.loadEnvFile(".env.test");
assertTestEnvironment(process.env);
const shopOrigin = "http://127.0.0.1:3100";
process.env.STOREFRONT_URL = shopOrigin;
// Synthetic fee for the disposable browser API only; never a merchant rate or a pilot default.
const browserDeliveryFee = "250.00";
if (
  process.env.COMMERCE_TEST_DELIVERY_FEE_KES &&
  process.env.COMMERCE_TEST_DELIVERY_FEE_KES !== browserDeliveryFee
)
  throw new Error(
    `Browser verification uses COMMERCE_TEST_DELIVERY_FEE_KES=${browserDeliveryFee}.`,
  );
process.env.COMMERCE_TEST_DELIVERY_FEE_KES = browserDeliveryFee;
const startupTimeout = process.env.CI ? 90_000 : 240_000;
export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/stock-setup.ts",
  timeout: 60000,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  expect: { timeout: 15000 },
  reporter: [
    ["list"],
    ["html", { open: "never" }],
    ["./scripts/browser-summary.ts"],
  ],
  use: {
    baseURL: shopOrigin,
    actionTimeout: 20000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "chromium", use: devices["Desktop Chrome"] },
    {
      name: "mobile",
      use: { ...devices["Pixel 7"], defaultBrowserType: "chromium" },
    },
  ],
  webServer: [
    {
      command: "node apps/api/dist/main.js",
      url: "http://127.0.0.1:4100/api/v1/health",
      timeout: startupTimeout,
    },
    {
      command:
        "node ../../node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3100",
      cwd: "apps/storefront",
      url: shopOrigin,
      timeout: startupTimeout,
    },
    {
      command:
        "node ../../node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3101",
      cwd: "apps/erp",
      url: "http://127.0.0.1:3101/login",
      timeout: startupTimeout,
    },
  ],
});

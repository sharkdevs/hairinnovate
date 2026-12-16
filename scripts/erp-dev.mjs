import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { storefrontOrigin } from "../packages/config/index.js";

function read(file) {
  return existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
}

function localShop() {
  if ((process.env.NODE_ENV ?? "development") !== "development") return {};

  // Next loads these after launch. Don't shadow even an empty override.
  const sources = [
    process.env,
    read(".env.development.local"),
    read(".env.local"),
    read(".env.development"),
    read(".env"),
  ];
  const mode = sources.find((s) => s.APP_ENV !== undefined)?.APP_ENV;
  if (mode !== undefined && mode !== "local") return {};
  const hasShop = sources.some((s) => s.STOREFRONT_URL !== undefined);
  if (mode !== undefined && hasShop) return {};

  const root = read("../../.env");
  if (root.APP_ENV !== "local") return {};
  const settings = {};
  if (mode === undefined) settings.APP_ENV = root.APP_ENV;
  if (!hasShop) {
    const origin = storefrontOrigin(root.APP_ENV, root.STOREFRONT_URL);
    if (origin) settings.STOREFRONT_URL = origin;
  }
  return settings;
}

const result = spawnSync(process.execPath, process.argv.slice(2), {
  env: { ...process.env, ...localShop() },
  stdio: "inherit",
});
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;

import { spawnSync } from "node:child_process";
if (
  process.env.APP_ENV !== "test" ||
  new URL(process.env.DATABASE_URL).pathname !== "/hair_test"
)
  throw new Error("Run env:test and start db:test before verify:local.");
const result = spawnSync(
  process.execPath,
  [process.env.npm_execpath, "verify"],
  { stdio: "inherit", env: process.env },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;

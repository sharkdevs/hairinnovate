import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

const dir = join(process.cwd(), ".local");
const clock = join(dir, "browser-test-login-window.json");

export async function beginStaffLoginWindow() {
  await mkdir(dir, { recursive: true });
  await writeFile(clock, "[]");
}

// All projects share one loopback client and one API. Pace the serial browser
// suite across worker restarts instead of disabling or resetting its login limit.
export async function takeStaffLoginSlot() {
  const starts: number[] = JSON.parse(await readFile(clock, "utf8"));
  const window = 62_000;
  const active = starts.filter((start) => Date.now() - start < window);
  if (active.length >= 7) await wait(active[0]! + window - Date.now());
  const now = Date.now();
  await writeFile(
    clock,
    JSON.stringify([...active.filter((s) => now - s < window), now]),
  );
}

import { PrismaClient } from "@prisma/client";
import { setTimeout } from "node:timers/promises";
import { drainOfflineNotices, sweepExpired } from "@hair/api/dist/worker";
const db = new PrismaClient();
const stop = new AbortController();
process.on("SIGTERM", () => stop.abort());
process.on("SIGINT", () => stop.abort());
async function run() {
  try {
    while (!stop.signal.aborted) {
      const results = await Promise.allSettled([
        sweepExpired(db),
        drainOfflineNotices(db),
      ]);
      if (results.some((result) => result.status === "rejected"))
        console.warn(
          "A worker sweep could not complete; it will resume on the next tick.",
        );
      try {
        await setTimeout(10000, null, { signal: stop.signal });
      } catch (e) {
        if (!stop.signal.aborted) throw e;
      }
    }
  } finally {
    await db.$disconnect();
  }
}
void run();

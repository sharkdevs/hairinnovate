import { PrismaClient } from "@prisma/client";
import { setTimeout } from "node:timers/promises";
import { sweepExpired } from "@hair/api/dist/worker";
const db = new PrismaClient();
const stop = new AbortController();
process.on("SIGTERM", () => stop.abort());
process.on("SIGINT", () => stop.abort());
async function run() {
  try {
    while (!stop.signal.aborted) {
      await sweepExpired(db);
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

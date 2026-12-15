import { PrismaClient } from "@prisma/client";
import { setTimeout } from "node:timers/promises";
import { drainOfflineNotices, sweepExpired } from "@hair/api/dist/worker";
import { readWorkerQueue } from "./queue";
import { createWorkerTick } from "./signals";
const db = new PrismaClient();
const stop = new AbortController();
process.on("SIGTERM", () => stop.abort());
process.on("SIGINT", () => stop.abort());
async function run() {
  const tick = createWorkerTick(
    () => sweepExpired(db),
    () => drainOfflineNotices(db),
    () => readWorkerQueue(db),
  );
  try {
    while (!stop.signal.aborted) {
      await tick();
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
void run().then(
  () =>
    console.log(
      JSON.stringify({
        event: "worker.lifecycle",
        timeMs: Date.now(),
        status: "stopped",
      }),
    ),
  () => {
    console.error(
      JSON.stringify({
        event: "worker.lifecycle",
        timeMs: Date.now(),
        status: "failed",
      }),
    );
    process.exitCode = 1;
  },
);

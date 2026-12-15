import type { readWorkerQueue } from "./queue";

export function createWorkerTick(
  expire: () => Promise<void>,
  drain: () => Promise<number>,
  snapshot: () => ReturnType<typeof readWorkerQueue>,
) {
  const failures = { hold_expiry: 0, notification_drain: 0 };
  let ticks = 0;
  async function observe(
    task: keyof typeof failures,
    work: () => Promise<unknown>,
  ) {
    try {
      await work();
    } catch {
      if (++failures[task] === 1)
        console.warn(
          JSON.stringify({
            event: "worker.task",
            timeMs: Date.now(),
            task,
            status: "failed",
            failedTicks: 1,
          }),
        );
      return;
    }
    if (failures[task]) {
      console.log(
        JSON.stringify({
          event: "worker.task",
          timeMs: Date.now(),
          task,
          status: "recovered",
          failedTicks: failures[task],
        }),
      );
      failures[task] = 0;
    }
  }
  return async () => {
    await Promise.all([
      observe("hold_expiry", expire),
      observe("notification_drain", drain),
    ]);
    if (ticks++ % 6 !== 0) return;
    const heartbeat = {
      event: "worker.queue",
      timeMs: Date.now(),
      expiryFailedTicks: failures.hold_expiry,
      drainFailedTicks: failures.notification_drain,
    };
    let counts;
    try {
      counts = await snapshot();
    } catch {
      console.warn(JSON.stringify({ ...heartbeat, status: "unavailable" }));
      return;
    }
    console.log(JSON.stringify({ ...heartbeat, status: "ok", ...counts }));
  };
}

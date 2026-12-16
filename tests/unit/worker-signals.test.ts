import assert from "node:assert/strict";
import { test } from "node:test";
import { createWorkerTick } from "../../apps/worker/src/signals";

test("independent tasks report failure transitions, continue work and sample only once per six ticks", async (t) => {
  const lines: string[] = [];
  t.mock.method(console, "log", (line: string) => lines.push(line));
  t.mock.method(console, "warn", (line: string) => lines.push(line));
  let expires = 0,
    drains = 0,
    reads = 0;
  const fail = () => {
    throw new Error("private fixture text");
  };
  const tick = createWorkerTick(
    async () => {
      if (++expires <= 2) fail();
    },
    async () => {
      if (++drains === 3) fail();
      return 0;
    },
    async () => {
      if (++reads === 1) fail();
      return {
        noticePending: 0,
        noticeDue: 0,
        noticeRetry: 0,
        noticeFailed: 2,
        noticeOldestOverdueMs: 0,
        ordersDue: 0,
        reservationsDue: 0,
        expiryOldestOverdueMs: 0,
      };
    },
  );
  for (let i = 0; i < 7; i++) await tick();
  assert.deepEqual([expires, drains, reads], [7, 7, 2]);
  assert.ok(lines.every((line) => !line.includes("private")));
  const events = lines.map((line) => JSON.parse(line));
  const transitions = events.filter((e) => e.event === "worker.task");
  for (const [task, failures] of [
    ["hold_expiry", 2],
    ["notification_drain", 1],
  ]) {
    assert.deepEqual(
      transitions
        .filter((e) => e.task === task)
        .map((e) => [e.status, e.failedTicks]),
      [
        ["failed", 1],
        ["recovered", failures],
      ],
    );
  }
  const samples = events.filter((e) => e.event === "worker.queue");
  assert.equal(samples[0].status, "unavailable");
  assert.ok(!("noticePending" in samples[0]));
  assert.equal(samples[0].expiryFailedTicks, 1);
  assert.equal(samples[1].status, "ok");
  assert.equal(samples[1].noticeFailed, 2);
  assert.deepEqual(
    [samples[1].expiryFailedTicks, samples[1].drainFailedTicks],
    [0, 0],
  );
});

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  nairobiDay,
  workloadFilter,
} from "../../apps/api/src/operations/workload";

test("the Nairobi day is a fixed UTC+3 calendar window with an inclusive start and exclusive end", () => {
  const cases: [string, string, string][] = [
    ["2026-03-10T00:00:00.000Z", "2026-03-10", "2026-03-09T21:00:00.000Z"],
    ["2026-03-10T20:59:59.999Z", "2026-03-10", "2026-03-09T21:00:00.000Z"],
    ["2026-03-10T21:00:00.000Z", "2026-03-11", "2026-03-10T21:00:00.000Z"],
    ["2026-12-31T21:00:00.000Z", "2027-01-01", "2026-12-31T21:00:00.000Z"],
    ["2028-02-28T21:30:00.000Z", "2028-02-29", "2028-02-28T21:00:00.000Z"],
  ];
  for (const [now, date, start] of cases) {
    const day = nairobiDay(new Date(now));
    assert.equal(day.date, date, now);
    assert.equal(day.start.toISOString(), start, now);
    assert.equal(+day.end - +day.start, 86_400_000, now);
    assert.ok(+day.start <= +new Date(now) && +new Date(now) < +day.end, now);
  }
});

test("due filters compare against the Nairobi day and never match an undated job", () => {
  const now = new Date("2026-03-10T12:00:00.000Z");
  const start = new Date("2026-03-09T21:00:00.000Z");
  const end = new Date("2026-03-10T21:00:00.000Z");
  assert.deepEqual(workloadFilter({ due: "today" }, now), {
    dueAt: { gte: start, lt: end },
  });
  assert.deepEqual(workloadFilter({ due: "overdue" }, now), {
    dueAt: { lt: start },
  });
  assert.deepEqual(workloadFilter({ assigned: "none" }, now), {
    assignedTo: null,
  });
  assert.deepEqual(workloadFilter({}, now), {});
});

import type { Prisma } from "@prisma/client";
import type { Db } from "../db";
import { branch, type Staff } from "./db-helpers";

// Kenya observes no daylight saving, so the Nairobi day is a fixed UTC+3 window.
const NAIROBI_OFFSET_MS = 3 * 3_600_000;
const DAY_MS = 86_400_000;

export function nairobiDay(now = new Date()) {
  const startLocal = Math.floor((+now + NAIROBI_OFFSET_MS) / DAY_MS) * DAY_MS;
  const start = new Date(startLocal - NAIROBI_OFFSET_MS);
  return {
    date: new Date(startLocal).toISOString().slice(0, 10),
    start,
    end: new Date(+start + DAY_MS),
  };
}

export const openJobs: Prisma.ServiceJobWhereInput = {
  status: { notIn: ["COMPLETED", "CANCELLED"] },
};

// A job is due today when its due time falls inside the Nairobi calendar day and overdue when it fell
// before that day began; undated jobs match neither because a null due time never satisfies a comparison.
export function workloadFilter(
  filter: { due?: "today" | "overdue"; assigned?: "none" },
  now = new Date(),
): Prisma.ServiceJobWhereInput {
  const day = nairobiDay(now);
  return {
    ...(filter.due === "today"
      ? { dueAt: { gte: day.start, lt: day.end } }
      : {}),
    ...(filter.due === "overdue" ? { dueAt: { lt: day.start } } : {}),
    ...(filter.assigned === "none" ? { assignedTo: null } : {}),
  };
}

// Branch managers see the whole branch; technicians (mine) only count work assigned to themselves, and the
// branch-wide unassigned figure is withheld from them.
export async function serviceWorkload(
  db: Db,
  actor: Staff,
  mine: boolean,
  now = new Date(),
) {
  const scope: Prisma.ServiceJobWhereInput = {
    branchId: branch(actor),
    ...openJobs,
    ...(mine ? { assignedTo: actor.id } : {}),
  };
  const count = (extra: Prisma.ServiceJobWhereInput) =>
    db.serviceJob.count({ where: { ...scope, ...extra } });
  const queries = [
    count(workloadFilter({ due: "today" }, now)),
    count(workloadFilter({ due: "overdue" }, now)),
    count({ status: "ON_HOLD" }),
  ];
  if (!mine) queries.push(count({ assignedTo: null }));
  const [dueToday, overdue, held, unassigned] = await db.$transaction(queries);
  return {
    date: nairobiDay(now).date,
    scope: mine ? ("assigned" as const) : ("branch" as const),
    dueToday,
    overdue,
    held,
    unassigned: mine ? null : (unassigned ?? 0),
  };
}

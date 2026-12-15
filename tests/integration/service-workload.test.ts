import "reflect-metadata";
import assert from "node:assert/strict";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { Db } from "../../apps/api/src/db";
import { tokenHash } from "../../apps/api/src/auth/password";
import { JobService } from "../../apps/api/src/operations/jobs";
import { RelationshipService } from "../../apps/api/src/operations/relationships";
import type { Staff } from "../../apps/api/src/operations/db-helpers";

const db = new Db(),
  jobs = new JobService(db),
  crm = new RelationshipService(db);
const key = randomUUID().slice(0, 8),
  kenyanPhone = () => `+2547${randomInt(10000000, 99999999)}`;
const DAY = 86_400_000;
const intakeFields = {
  itemDescription: "Synthetic unit",
  conditionOnIntake: "Synthetic frayed edge",
  instructions: "Repair the edge",
  accessories: [],
  collectorName: "Test collector",
};
let manager: Staff, techA: Staff, techB: Staff;
let otherManager: Staff, otherTech: Staff;
let branchA: string, branchB: string, serviceTypeId: string;
const ids: Record<string, string> = {};
let nairobiToday = "";
const typeIds: string[] = [];

async function fixture(
  name: string,
  options: {
    dueAt?: number;
    to?: Staff;
    status?: "ON_HOLD" | "COMPLETED" | "CANCELLED";
    actor?: Staff;
  } = {},
) {
  const actor = options.actor ?? manager;
  const customer = await crm.customer(actor, {
    name: `Synthetic ${name} ${key}`,
    phone: kenyanPhone(),
  });
  const job = await jobs.intake(actor, {
    ...intakeFields,
    itemDescription: `Synthetic ${name} ${key}`,
    customerId: customer.id,
    serviceTypeId,
    ...(options.dueAt === undefined
      ? {}
      : { dueAt: new Date(options.dueAt).toISOString() }),
  });
  if (options.to) await jobs.assign(actor, job.id, { userId: options.to.id });
  if (options.status === "CANCELLED")
    await jobs.change(actor, job.id, {
      status: "CANCELLED",
      reason: "Synthetic cancellation",
    });
  else if (options.status)
    await db.serviceJob.update({
      where: { id: job.id },
      data: { status: options.status },
    });
  ids[name] = job.id;
  return job.id;
}

before(async () => {
  assertTestEnvironment(process.env);
  const { nairobiDay } = await import("../../apps/api/src/operations/workload");
  const day = nairobiDay();
  nairobiToday = day.date;
  const org = await db.organisation.create({
    data: { code: `sw-${key}`, name: "Synthetic workload lab" },
  });
  const [a, b] = await Promise.all(
    ["A", "B"].map((code) =>
      db.branch.create({
        data: {
          code: `sw-${code}-${key}`,
          name: `Synthetic workload ${code}`,
          organisationId: org.id,
        },
      }),
    ),
  );
  branchA = a.id;
  branchB = b.id;
  const roleFor = async (permissionCode: string) => {
    const permission = await db.permission.upsert({
      where: { code: permissionCode },
      update: {},
      create: { code: permissionCode },
    });
    return db.role.create({
      data: {
        code: `sw-${permissionCode}-${randomUUID().slice(0, 6)}`,
        permissions: { create: { permissionId: permission.id } },
      },
    });
  };
  const [manageRole, workRole] = await Promise.all([
    roleFor("services.manage"),
    roleFor("services.work"),
  ]);
  const staff = async (
    label: string,
    branchId: string,
    roleId: string,
    permissions: string[],
  ): Promise<Staff> => {
    const user = await db.user.create({
      data: {
        email: `${label}-${key}@example.invalid`,
        name: `Synthetic ${label}`,
        passwordHash: "unusable",
        branchId,
        roles: { create: { roleId } },
      },
    });
    return { id: user.id, branchId, permissions };
  };
  const desk = ["services.manage", "customers.manage"];
  [manager, techA, techB, otherManager, otherTech] = await Promise.all([
    staff("manager", branchA, manageRole.id, desk),
    staff("tech-a", branchA, workRole.id, ["services.work"]),
    staff("tech-b", branchA, workRole.id, ["services.work"]),
    staff("other-manager", branchB, manageRole.id, desk),
    staff("other-tech", branchB, workRole.id, ["services.work"]),
  ]);
  const type = await jobs.newType(manager, {
    name: `Synthetic workload service ${key}`,
    kind: "SERVICE",
  });
  serviceTypeId = type.id;
  typeIds.push(type.id);

  const past = +day.start - 3 * DAY;
  await fixture("overdue just before midnight", {
    dueAt: +day.start - 60_000,
    to: techA,
  });
  await fixture("due at midnight", { dueAt: +day.start, to: techA });
  await fixture("due at the last second", { dueAt: +day.end - 1000 });
  await fixture("due tomorrow", { dueAt: +day.end, to: techB });
  await fixture("undated");
  await fixture("held and overdue", {
    dueAt: past,
    to: techB,
    status: "ON_HOLD",
  });
  await fixture("held and undated", { status: "ON_HOLD" });
  await fixture("cancelled and overdue", {
    dueAt: past,
    to: techA,
    status: "CANCELLED",
  });
  await fixture("completed and overdue", {
    dueAt: past,
    to: techA,
    status: "COMPLETED",
  });
  await fixture("other branch overdue", {
    dueAt: past,
    actor: otherManager,
  });
});
after(async () => {
  try {
    await db.branch.updateMany({
      where: { id: { in: [branchA, branchB].filter(Boolean) } },
      data: { active: false },
    });
    await db.serviceType.updateMany({
      where: { id: { in: typeIds } },
      data: { active: false },
    });
  } finally {
    await db.$disconnect();
  }
});

const idsOf = (page: { items: { id: string }[] }) =>
  page.items.map((j) => j.id).sort();
const named = (...names: string[]) => names.map((n) => ids[n]).sort();

test("branch workload counts due today, overdue, held and unassigned open jobs by Nairobi day", async () => {
  const workload = await jobs.workload(manager);
  assert.equal(workload.date, nairobiToday);
  assert.equal(workload.scope, "branch");
  // Midnight is inclusive for today; a minute earlier is overdue; undated and tomorrow are neither.
  assert.equal(workload.dueToday, 2);
  assert.equal(workload.overdue, 2);
  assert.equal(workload.held, 2);
  assert.equal(workload.unassigned, 3);

  assert.deepEqual(
    idsOf(await jobs.list(manager, { due: "today" })),
    named("due at midnight", "due at the last second"),
  );
  assert.deepEqual(
    idsOf(await jobs.list(manager, { due: "overdue" })),
    named("overdue just before midnight", "held and overdue"),
  );
  assert.deepEqual(
    idsOf(await jobs.list(manager, { status: "ON_HOLD" })),
    named("held and overdue", "held and undated"),
  );
  assert.deepEqual(
    idsOf(await jobs.list(manager, { assigned: "none" })),
    named("due at the last second", "undated", "held and undated"),
  );
  // The counts equal the totals behind the linked, filtered job lists.
  assert.equal(
    (await jobs.list(manager, { due: "overdue" })).total,
    workload.overdue,
  );
  assert.equal(
    (await jobs.list(manager, { assigned: "none" })).total,
    workload.unassigned,
  );

  // Closed jobs never count, even when a status filter asks for them.
  for (const status of ["CANCELLED", "COMPLETED"] as const)
    assert.equal(
      (await jobs.list(manager, { due: "overdue", status })).total,
      0,
    );
  const open = await jobs.list(manager, { status: "OPEN", due: "overdue" });
  assert.ok(!idsOf(open).includes(ids["cancelled and overdue"]));
  assert.ok(!idsOf(open).includes(ids["completed and overdue"]));
  // The ordinary open count on the dashboard is unchanged by the new filters.
  assert.equal(
    await db.serviceJob.count({
      where: {
        branchId: branchA,
        status: { notIn: ["COMPLETED", "CANCELLED"] },
      },
    }),
    7,
  );
});

test("technicians see only their own assigned workload and never branch-wide figures", async () => {
  const mine = await jobs.workload(techA, true);
  assert.deepEqual(
    { ...mine, date: undefined },
    {
      date: undefined,
      scope: "assigned",
      dueToday: 1,
      overdue: 1,
      held: 0,
      unassigned: null,
    },
  );
  const other = await jobs.workload(techB, true);
  assert.equal(other.dueToday, 0);
  assert.equal(other.overdue, 1);
  assert.equal(other.held, 1);
  assert.equal(other.unassigned, null);
  const outsider = await jobs.workload(otherTech, true);
  assert.deepEqual(
    [outsider.dueToday, outsider.overdue, outsider.held],
    [0, 0, 0],
  );

  assert.deepEqual(idsOf(await jobs.list(techA, { due: "today" }, true)), [
    ids["due at midnight"],
  ]);
  assert.deepEqual(idsOf(await jobs.list(techA, { due: "overdue" }, true)), [
    ids["overdue just before midnight"],
  ]);
  assert.deepEqual(idsOf(await jobs.list(techB, { due: "overdue" }, true)), [
    ids["held and overdue"],
  ]);
  assert.equal((await jobs.list(techA, { status: "ON_HOLD" }, true)).total, 0);
  // Unassigned work belongs to nobody a technician may see.
  assert.equal((await jobs.list(techA, { assigned: "none" }, true)).total, 0);
  const view = JSON.stringify(await jobs.list(techA, { due: "overdue" }, true));
  assert.doesNotMatch(view, /"(?:customer|customerId|phone|assignee)"/);
});

test("workload is branch scoped and the filters are bounded", async () => {
  const outsider = await jobs.workload(otherManager);
  assert.equal(outsider.overdue, 1);
  assert.equal(outsider.unassigned, 1);
  assert.equal(outsider.dueToday, 0);
  assert.deepEqual(idsOf(await jobs.list(otherManager, { due: "overdue" })), [
    ids["other branch overdue"],
  ]);
  assert.ok(
    !(await jobs.list(manager, { due: "overdue" })).items.some(
      (j) => j.id === ids["other branch overdue"],
    ),
  );
  for (const bad of [
    { due: "tomorrow" },
    { due: "" },
    { assigned: "all" },
    { assigned: "me" },
    { due: ["today", "overdue"] },
    { workload: "1" },
  ])
    await assert.rejects(
      async () => jobs.list(manager, bad),
      /Invalid request/,
    );
});

test("workload routes require the matching role and reach the right queue", async () => {
  const { makeApp } = await import("../../apps/api/src/application");
  const token = async (userId: string) => {
    const raw = randomBytes(32).toString("base64url");
    await db.staffSession.create({
      data: {
        userId,
        tokenHash: tokenHash(raw),
        expiresAt: new Date(Date.now() + 60_000),
      },
    });
    return raw;
  };
  const [lead, tech] = await Promise.all([token(manager.id), token(techA.id)]);
  const app = await makeApp();
  try {
    await app.listen(0, "127.0.0.1");
    const base = `${await app.getUrl()}/api/v1`;
    const get = (route: string, bearer?: string) =>
      fetch(base + route, {
        headers: bearer ? { Authorization: `Bearer ${bearer}` } : {},
      });
    assert.equal((await get("/admin/service-jobs/workload")).status, 401);
    assert.equal((await get("/admin/work/jobs/workload")).status, 401);
    assert.equal((await get("/admin/service-jobs/workload", tech)).status, 403);
    assert.equal((await get("/admin/work/jobs/workload", lead)).status, 403);

    const branch = await get("/admin/service-jobs/workload", lead);
    assert.equal(branch.status, 200);
    assert.deepEqual(await branch.json(), {
      date: nairobiToday,
      scope: "branch",
      dueToday: 2,
      overdue: 2,
      held: 2,
      unassigned: 3,
    });
    const own = await get("/admin/work/jobs/workload", tech);
    assert.equal(own.status, 200);
    assert.deepEqual(await own.json(), {
      date: nairobiToday,
      scope: "assigned",
      dueToday: 1,
      overdue: 1,
      held: 0,
      unassigned: null,
    });
    const filtered = await get("/admin/service-jobs?due=overdue", lead);
    assert.equal(filtered.status, 200);
    assert.equal(((await filtered.json()) as { total: number }).total, 2);
    const mineOnly = await get("/admin/work/jobs?due=today", tech);
    assert.equal(((await mineOnly.json()) as { total: number }).total, 1);
    assert.equal(
      (await get("/admin/service-jobs?due=later", lead)).status,
      400,
    );
  } finally {
    await app.close();
  }
});

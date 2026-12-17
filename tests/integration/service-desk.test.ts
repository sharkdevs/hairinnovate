import "reflect-metadata";
import assert from "node:assert/strict";
import { randomInt, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { Db } from "../../apps/api/src/db";
import { JobService } from "../../apps/api/src/operations/jobs";
import { RelationshipService } from "../../apps/api/src/operations/relationships";
import type { Staff } from "../../apps/api/src/operations/db-helpers";

const db = new Db(),
  jobs = new JobService(db),
  crm = new RelationshipService(db);
const key = randomUUID().slice(0, 8),
  kenyanPhone = () => `+2547${randomInt(10000000, 99999999)}`;
const intakeFields = {
  itemDescription: "Synthetic unit",
  conditionOnIntake: "Synthetic frayed edge",
  instructions: "Repair the edge",
  accessories: [],
  collectorName: "Test collector",
};
let manager: Staff, reception: Staff, tech: Staff, techTwo: Staff;
let otherManager: Staff, otherTech: Staff;
let branchA: string, branchB: string, serviceTypeId: string;
const typeIds: string[] = [];

type Money = { toFixed(places: number): string };
type StaffJob = {
  status: string;
  customer: { name: string; phone: string };
  assignee: { id: string; name: string } | null;
  serviceType: { name: string; kind: string };
  quotedTotal: Money | null;
  approvedTotal: Money | null;
  quotes: {
    revision: number;
    total: Money;
    lines: unknown[];
    approval: { decision: string } | null;
  }[];
};
// detail() returns one of two shapes by role; manager reads are the staff one.
async function staffJob(id: string) {
  return (await jobs.detail(manager, id)) as unknown as StaffJob;
}
async function newType(name: string, kind = "SERVICE") {
  const type = await jobs.newType(manager, { name: `${name} ${key}`, kind });
  typeIds.push(type.id);
  return type;
}
async function newCustomer(actor: Staff, name: string, phone = kenyanPhone()) {
  return crm.customer(actor, { name, phone });
}
async function newJob(label: string, extra: Record<string, unknown> = {}) {
  const customer = await newCustomer(manager, `Synthetic ${label} ${key}`);
  const job = await jobs.intake(manager, {
    ...intakeFields,
    itemDescription: `Synthetic unit ${label} ${key}`,
    customerId: customer.id,
    serviceTypeId,
    ...extra,
  });
  return { job, customer };
}
async function everyPage(
  read: (query: { offset: number; limit: number }) => Promise<{
    items: { id: string }[];
    total: number;
    offset: number;
    limit: number;
    hasMore: boolean;
  }>,
  limit: number,
) {
  const ids: string[] = [],
    sizes: number[] = [];
  let total = -1;
  for (let offset = 0; ; offset += limit) {
    const page = await read({ offset, limit });
    assert.equal(page.offset, offset);
    assert.equal(page.limit, limit);
    assert.ok(page.items.length <= limit);
    if (total >= 0) assert.equal(page.total, total);
    total = page.total;
    ids.push(...page.items.map((item) => item.id));
    sizes.push(page.items.length);
    if (!page.hasMore) break;
    assert.equal(page.items.length, limit);
  }
  return { ids, sizes, total };
}

before(async () => {
  assertTestEnvironment(process.env);
  const org = await db.organisation.create({
    data: { code: `sd-${key}`, name: "Synthetic service desk lab" },
  });
  const [a, b] = await Promise.all(
    ["A", "B"].map((code) =>
      db.branch.create({
        data: {
          code: `sd-${code}-${key}`,
          name: `Synthetic desk ${code}`,
          organisationId: org.id,
        },
      }),
    ),
  );
  branchA = a.id;
  branchB = b.id;
  const permission = await db.permission.upsert({
    where: { code: "services.work" },
    update: {},
    create: { code: "services.work" },
  });
  const role = await db.role.create({
    data: {
      code: `sd-tech-${key}`,
      permissions: { create: { permissionId: permission.id } },
    },
  });
  const staff = async (
    label: string,
    branchId: string,
    permissions: string[],
  ): Promise<Staff> => {
    const user = await db.user.create({
      data: {
        email: `${label}-${key}@example.invalid`,
        name: `Synthetic ${label}`,
        passwordHash: "unusable",
        branchId,
        ...(permissions.includes("services.work")
          ? { roles: { create: { roleId: role.id } } }
          : {}),
      },
    });
    return { id: user.id, branchId, permissions };
  };
  const desk = ["services.manage", "customers.manage"];
  [manager, reception, tech, techTwo, otherManager, otherTech] =
    await Promise.all([
      staff("manager", branchA, [...desk, "prices.edit"]),
      staff("reception", branchA, desk),
      staff("tech", branchA, ["services.work"]),
      staff("tech-two", branchA, ["services.work"]),
      staff("other-manager", branchB, [...desk, "prices.edit"]),
      staff("other-tech", branchB, ["services.work"]),
    ]);
  serviceTypeId = (await newType("Synthetic alteration")).id;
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

test("service requests page stably past the first default page and resolve one older request", async () => {
  const type = await newType("Synthetic request paging");
  const base = Date.UTC(2026, 0, 1, 12);
  await db.serviceRequest.createMany({
    data: Array.from({ length: 55 }, (_, i) => ({
      reference: `REQ-SD-${key}-${String(i).padStart(2, "0")}`,
      branchId: branchA,
      serviceTypeId: type.id,
      name: `Synthetic requester ${i}`,
      phone: i === 54 ? "+254711000123" : kenyanPhone(),
      description: "Synthetic request",
      status: i < 5 ? "RECEIVED" : "REQUESTED",
      // Groups of three share a timestamp so the id tiebreak is exercised.
      createdAt: new Date(base - Math.floor(i / 3) * 60_000),
    })),
  });
  await db.serviceRequest.create({
    data: {
      reference: `REQ-SD-B-${key}`,
      branchId: branchB,
      serviceTypeId: type.id,
      name: "Synthetic other branch requester",
      phone: kenyanPhone(),
      description: "Synthetic request",
    },
  });
  const first = await jobs.requests(reception, {});
  assert.equal(first.items.length, 50);
  assert.equal(first.total, 55);
  assert.ok(first.hasMore);
  const oldest = await db.serviceRequest.findFirstOrThrow({
    where: { reference: `REQ-SD-${key}-54` },
  });
  assert.ok(!first.items.some((r) => r.id === oldest.id));

  const walked = await everyPage((q) => jobs.requests(reception, q), 7);
  assert.equal(walked.total, 55);
  assert.deepEqual(walked.sizes, [7, 7, 7, 7, 7, 7, 7, 6]);
  assert.equal(new Set(walked.ids).size, 55);
  assert.ok(walked.ids.includes(oldest.id));
  const ordered = await db.serviceRequest.findMany({
    where: { branchId: branchA },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    select: { id: true },
  });
  assert.deepEqual(
    walked.ids,
    ordered.map((r) => r.id),
  );
  const past = await jobs.requests(reception, { offset: 100, limit: 10 });
  assert.deepEqual(
    [past.items.length, past.hasMore, past.total],
    [0, false, 55],
  );

  assert.equal(
    (await jobs.requests(reception, { status: "RECEIVED" })).total,
    5,
  );
  const byReference = await jobs.requests(reception, {
    q: `req-sd-${key}-54`,
  });
  assert.deepEqual(
    byReference.items.map((r) => r.id),
    [oldest.id],
  );
  for (const phone of ["0711 000 123", "+254711000123", "0711000"])
    assert.deepEqual(
      (await jobs.requests(reception, { q: phone })).items.map((r) => r.id),
      [oldest.id],
    );
  assert.equal(
    (await jobs.requests(reception, { q: "no-such-request" })).total,
    0,
  );

  const detail = await jobs.requestDetail(reception, oldest.id);
  assert.equal(detail.reference, oldest.reference);
  assert.deepEqual(detail.serviceType, { name: type.name, active: true });
  assert.equal(detail.job, null);
  await assert.rejects(
    jobs.requestDetail(otherManager, oldest.id),
    /not found/i,
  );
  await assert.rejects(jobs.requestDetail(reception, "not-a-uuid"));
  assert.equal((await jobs.requests(otherManager, {})).total, 1);
  assert.ok(
    (await jobs.requests(otherManager, {})).items.every(
      (r) => r.branchId === branchB,
    ),
  );

  for (const bad of [
    { limit: 101 },
    { limit: 0 },
    { offset: -1 },
    { status: "BOGUS" },
    { branchId: branchB },
    { q: "x".repeat(81) },
  ])
    await assert.rejects(jobs.requests(reception, bad), /Invalid request/);
});

test("job cards and technician queues are branch and assignment scoped and page without gaps", async () => {
  const made: Awaited<ReturnType<typeof newJob>>[] = [];
  for (let i = 0; i < 26; i++) made.push(await newJob(`queue ${i}`));
  const assignedToTech = made.slice(0, 22),
    odd = made[22],
    unassigned = made.slice(23);
  for (const { job } of assignedToTech)
    await jobs.assign(manager, job.id, { userId: tech.id });
  await jobs.assign(manager, odd.job.id, { userId: techTwo.id });
  await jobs.change(manager, made[0].job.id, {
    status: "CANCELLED",
    reason: "Synthetic cancellation",
  });
  await jobs.change(manager, made[1].job.id, { status: "ASSESSMENT" });
  const mine = new Set(assignedToTech.map((m) => m.job.id));

  const all = await everyPage((q) => jobs.list(reception, q), 10);
  assert.deepEqual(all.sizes, [10, 10, 6]);
  assert.equal(new Set(all.ids).size, 26);
  const ordered = await db.serviceJob.findMany({
    where: { branchId: branchA },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    select: { id: true },
  });
  assert.deepEqual(
    all.ids,
    ordered.map((r) => r.id),
  );

  const queue = await everyPage((q) => jobs.list(tech, q, true), 10);
  assert.deepEqual(queue.sizes, [10, 10, 2]);
  assert.deepEqual(new Set(queue.ids), mine);
  assert.deepEqual(
    (await jobs.list(techTwo, {}, true)).items.map((j) => j.id),
    [odd.job.id],
  );
  assert.equal((await jobs.list(otherTech, {}, true)).total, 0);
  assert.equal((await jobs.list(otherManager, {})).total, 0);
  const secondPage = await jobs.list(tech, { offset: 10, limit: 10 }, true);
  assert.equal(secondPage.items.length, 10);
  const view = JSON.stringify(secondPage.items);
  assert.doesNotMatch(
    view,
    /"(?:customer|customerId|phone|collectorName|amountPaid|approvedTotal|quotedTotal|currency|assignee)"/,
  );
  assert.ok(secondPage.items.every((j) => "serviceType" in j));
  await assert.rejects(jobs.detail(otherManager, made[2].job.id), /not found/i);
  await assert.rejects(jobs.detail(tech, odd.job.id, true), /not found/i);
  await assert.rejects(
    jobs.detail(tech, unassigned[0].job.id, true),
    /not found/i,
  );

  const open = await jobs.list(reception, { status: "OPEN" });
  assert.equal(open.total, 25);
  assert.ok(!open.items.some((j) => j.id === made[0].job.id));
  assert.equal((await jobs.list(reception, { status: "CANCELLED" })).total, 1);
  assert.deepEqual(
    (await jobs.list(reception, { status: "ASSESSMENT" })).items.map(
      (j) => j.id,
    ),
    [made[1].job.id],
  );
  assert.equal((await jobs.list(tech, { status: "OPEN" }, true)).total, 21);

  const target = made[5];
  const found = async (q: string) =>
    (await jobs.list(reception, { q })).items.map((j) => j.id);
  assert.deepEqual(await found(target.job.jobNumber.toLowerCase()), [
    target.job.id,
  ]);
  assert.deepEqual(await found(`Synthetic queue 5 ${key}`), [target.job.id]);
  assert.deepEqual(await found(target.customer.phone), [target.job.id]);
  assert.deepEqual(await found(`0${target.customer.phone.slice(4)}`), [
    target.job.id,
  ]);
  assert.deepEqual(
    (await jobs.list(tech, { q: target.job.jobNumber }, true)).items.map(
      (j) => j.id,
    ),
    [target.job.id],
  );
  // Technicians never see customer identity, so it must not be searchable either.
  assert.equal(
    (await jobs.list(tech, { q: target.customer.phone }, true)).total,
    0,
  );
  assert.equal(
    (await jobs.list(tech, { q: `Synthetic queue 5 ${key}` }, true)).total,
    0,
  );
  assert.equal(
    (await jobs.list(otherManager, { q: target.job.jobNumber })).total,
    0,
  );

  const card = await staffJob(target.job.id);
  assert.equal(card.customer.name, target.customer.name);
  assert.equal(card.assignee?.name, "Synthetic tech");
  assert.equal(card.serviceType.name, `Synthetic alteration ${key}`);
  for (const bad of [{ limit: 101 }, { status: "BOGUS" }, { offset: 100001 }])
    await assert.rejects(jobs.list(reception, bad), /Invalid request/);
  await assert.rejects(jobs.list(tech, { q: "x".repeat(81) }, true), /Invalid/);
});

test("service types can be edited, priced, cleared and retired with permission, audit and active-only public listings", async () => {
  const type = await newType("Synthetic priced service");
  const audits = () =>
    db.auditEvent.count({
      where: { action: "service.type.updated", entityId: type.id },
    });
  const publicType = async () =>
    (await jobs.types()).items.find((t) => t.id === type.id);

  await assert.rejects(
    async () => jobs.editType(reception, type.id, { indicativePrice: "10.00" }),
    /Forbidden/,
  );
  await assert.rejects(
    async () => jobs.editType(reception, type.id, { indicativePrice: null }),
    /Forbidden/,
  );
  assert.equal(await audits(), 0);
  assert.equal((await publicType())?.indicativePrice, null);

  const priced = await jobs.editType(manager, type.id, {
    indicativePrice: "1500.00",
  });
  assert.equal(priced.indicativePrice?.toFixed(2), "1500.00");
  assert.equal((await publicType())?.indicativePrice?.toFixed(2), "1500.00");
  const repriced = await jobs.editType(manager, type.id, {
    indicativePrice: "1750.5",
  });
  assert.equal(repriced.indicativePrice?.toFixed(2), "1750.50");
  const cleared = await jobs.editType(manager, type.id, {
    indicativePrice: null,
  });
  assert.equal(cleared.indicativePrice, null);
  assert.equal((await publicType())?.indicativePrice, null);

  const renamed = await jobs.editType(reception, type.id, {
    name: `Synthetic renamed ${key}`,
  });
  assert.equal(renamed.name, `Synthetic renamed ${key}`);
  const retired = await jobs.editType(reception, type.id, { active: false });
  assert.equal(retired.active, false);
  assert.equal(await publicType(), undefined);
  assert.ok(
    (await jobs.allTypes({ q: `Synthetic renamed ${key}` })).items.some(
      (t) => t.id === type.id && !t.active,
    ),
  );
  await assert.rejects(
    jobs.request({
      name: "Synthetic customer",
      phone: kenyanPhone(),
      description: "Synthetic request",
      serviceTypeId: type.id,
      branchId: branchA,
    }),
    /not found/i,
  );
  await jobs.editType(manager, type.id, { active: true });
  assert.ok(await publicType());
  assert.equal(await audits(), 6);
  const latest = await db.auditEvent.findFirstOrThrow({
    where: { action: "service.type.updated", entityId: type.id },
    orderBy: { createdAt: "desc" },
  });
  assert.equal(latest.actorId, manager.id);

  for (const bad of [
    {},
    { currency: "KES" },
    { indicativePrice: "-1" },
    { active: "no" },
  ])
    await assert.rejects(
      async () => jobs.editType(manager, type.id, bad),
      /Invalid request/,
    );
  await assert.rejects(
    jobs.editType(manager, randomUUID(), { active: false }),
    /not found/i,
  );
  assert.equal(await audits(), 6);

  const listing = await jobs.allTypes({ limit: 100 });
  const firstInactive = listing.items.findIndex((t) => !t.active);
  assert.ok(
    firstInactive === -1 ||
      listing.items.slice(firstInactive).every((t) => !t.active),
  );
  const one = await jobs.allTypes({ limit: 1 });
  assert.equal(one.items.length, 1);
  assert.ok(one.hasMore);
  assert.ok(one.total >= 2);
});

test("a retired service type that partial name matches push past a page is still read exactly by its id", async () => {
  const named = async (name: string) => {
    const type = await jobs.newType(manager, { name, kind: "SERVICE" });
    typeIds.push(type.id);
    return type;
  };
  // A short name retired behind offered services whose names contain it, as with "Wig" and "Wig fitting …".
  const wig = await named(`Synthetic wig ${key}`);
  const fittings = [
    await named(`Synthetic wig ${key} fitting a`),
    await named(`Synthetic wig ${key} fitting b`),
  ];
  // Names may be up to 100 characters, longer than any search term.
  const long = await named(`Synthetic long ${key} `.padEnd(100, "x"));
  await jobs.editType(manager, wig.id, { active: false });

  const search = await jobs.allTypes({ q: `WIG ${key}`, limit: 2 });
  assert.deepEqual(
    search.items.map((t) => t.id),
    fittings.map((t) => t.id),
  );
  assert.equal(search.total, 3);
  assert.ok(search.hasMore);
  const exact = await jobs.allTypes({ id: wig.id });
  assert.deepEqual(
    exact.items.map((t) => [t.id, t.name, t.active]),
    [[wig.id, `Synthetic wig ${key}`, false]],
  );
  assert.deepEqual([exact.total, exact.hasMore], [1, false]);
  assert.deepEqual(
    (await jobs.allTypes({ id: long.id, limit: 1 })).items.map((t) => t.name),
    [long.name],
  );
  assert.equal(long.name.length, 100);
  // With both filters the record must match both; an unknown id lists nothing.
  assert.equal((await jobs.allTypes({ id: wig.id, q: "fitting" })).total, 0);
  const none = await jobs.allTypes({ id: randomUUID() });
  assert.deepEqual([none.items, none.total, none.hasMore], [[], 0, false]);

  await jobs.editType(manager, wig.id, { active: true });
  assert.deepEqual(
    (await jobs.allTypes({ id: wig.id })).items.map((t) => t.active),
    [true],
  );
  assert.equal(
    (await jobs.allTypes({ q: `wig ${key}`, limit: 2 })).items[0]?.id,
    wig.id,
  );
  // The unfiltered list keeps its existing contract; malformed or other filters are still refused.
  assert.equal((await jobs.allTypes({})).limit, 50);
  for (const bad of [
    { q: "x".repeat(81) },
    { id: "JOB-1" },
    { status: "RETIRED" },
  ])
    await assert.rejects(jobs.allTypes(bad), /Invalid request/);
});

test("intake resolves an older request, refuses a retired service and then accepts it once", async () => {
  const type = await newType("Synthetic retiring service");
  const phone = kenyanPhone();
  const request = await jobs.request({
    name: `Synthetic requester ${key}`,
    phone,
    description: "Synthetic request",
    serviceTypeId: type.id,
    branchId: branchA,
  });
  const before = await jobs.requestDetail(reception, request.id);
  assert.equal(before.status, "REQUESTED");
  assert.deepEqual(before.serviceType, { name: type.name, active: true });

  await jobs.editType(manager, type.id, { active: false });
  assert.equal(
    (await jobs.requestDetail(reception, request.id)).serviceType.active,
    false,
  );
  await assert.rejects(
    jobs.intake(reception, {
      ...intakeFields,
      requestId: request.id,
      verifiedPhone: phone,
    }),
    /not found/i,
  );
  assert.equal(
    (await jobs.requestDetail(reception, request.id)).status,
    "REQUESTED",
  );

  await jobs.editType(manager, type.id, { active: true });
  await assert.rejects(
    jobs.intake(otherManager, {
      ...intakeFields,
      requestId: request.id,
      verifiedPhone: phone,
    }),
    /unavailable/i,
  );
  await assert.rejects(
    jobs.intake(reception, {
      ...intakeFields,
      requestId: request.id,
      verifiedPhone: kenyanPhone(),
    }),
    /does not match/i,
  );
  const job = await jobs.intake(reception, {
    ...intakeFields,
    requestId: request.id,
    verifiedPhone: phone,
  });
  const after = await jobs.requestDetail(reception, request.id);
  assert.equal(after.status, "RECEIVED");
  assert.deepEqual(after.job, { id: job.id, jobNumber: job.jobNumber });
  await assert.rejects(
    jobs.intake(reception, {
      ...intakeFields,
      requestId: request.id,
      verifiedPhone: phone,
    }),
    /unavailable/i,
  );
  assert.equal(
    (await jobs.requests(reception, { q: request.reference })).items[0].job
      ?.jobNumber,
    job.jobNumber,
  );
});

test("branch contact search finds a walk-in customer by name or phone within the branch only", async () => {
  const phone = kenyanPhone();
  const mine = await newCustomer(reception, `Synthetic walk-in ${key}`, phone);
  const theirs = await newCustomer(otherManager, `Synthetic walk-in ${key}`);
  await newCustomer(reception, `Synthetic additional contact ${key}`);
  const names = async (actor: Staff, q: string) =>
    (await crm.customers(actor, { q })).items.map((c) => c.id);
  assert.deepEqual(await names(reception, `walk-in ${key}`), [mine.id]);
  assert.deepEqual(await names(otherManager, `walk-in ${key}`), [theirs.id]);
  assert.deepEqual(await names(reception, `0${phone.slice(4)}`), [mine.id]);
  assert.deepEqual(await names(reception, phone), [mine.id]);
  assert.deepEqual(await names(reception, theirs.phone), []);
  const page = await crm.customers(reception, { limit: 1 });
  assert.equal(page.items.length, 1);
  assert.ok(page.hasMore);
  assert.ok(page.total >= 1);
  await assert.rejects(crm.customers(reception, { q: "x".repeat(81) }));
  await assert.rejects(crm.customers(reception, { limit: 101 }));
});

test("a two-line quote reaches the private approval with exact totals and every change needs fresh approval", async () => {
  const { job } = await newJob("itemised");
  const id = job.id,
    token = job.accessToken;
  await jobs.assign(manager, id, { userId: tech.id });
  await jobs.change(manager, id, { status: "ASSESSMENT" });
  const lines = [
    { description: "Synthetic labour", quantity: 2, unitPrice: "60.20" },
    { description: "Synthetic trim", quantity: 1, unitPrice: "15.05" },
  ];
  const quote = {
    scope: "Replace the edge and add trim",
    currency: "KES",
    deposit: "20.00",
    lines,
  };
  const command = randomUUID();
  const first = await jobs.quote(manager, id, quote, command);
  assert.equal(first.total.toFixed(2), "135.45");
  assert.equal(first.deposit.toFixed(2), "20.00");
  // Lines have no position column, so compare them as a set rather than by order.
  const lineSummary = (quoteLines: typeof first.lines) =>
    quoteLines
      .map((l) => `${l.description} x${l.quantity} @${l.unitPrice.toFixed(2)}`)
      .sort();
  assert.deepEqual(lineSummary(first.lines), [
    "Synthetic labour x2 @60.20",
    "Synthetic trim x1 @15.05",
  ]);
  assert.equal((await jobs.quote(manager, id, quote, command)).id, first.id);
  const staffCard = await staffJob(id);
  assert.equal(staffCard.status, "AWAITING_CUSTOMER_APPROVAL");
  assert.equal(staffCard.quotes[0].lines.length, 2);
  assert.equal(staffCard.quotedTotal?.toFixed(2), "135.45");
  assert.equal(staffCard.approvedTotal, null);

  const privateView = await jobs.privateJob(id, token);
  assert.equal(privateView.quotes[0].lines.length, 2);
  assert.equal(privateView.quotes[0].total.toFixed(2), "135.45");
  assert.equal(privateView.quotes[0].approval, null);
  await jobs.approve(id, token, { quoteId: first.id, decision: "APPROVED" });
  const approved = await jobs.privateJob(id, token);
  assert.equal(approved.status, "APPROVED");
  assert.equal(approved.approvedTotal?.toFixed(2), "135.45");
  assert.equal(approved.quotes[0].approval?.decision, "APPROVED");

  await assert.rejects(
    jobs.change(tech, id, { status: "IN_PROGRESS" }, true),
    /deposit/,
  );
  await jobs.settlement(manager, id, {
    amount: "20.00",
    currency: "KES",
    reference: `sd-deposit-${key}-${id}`,
  });
  await jobs.change(tech, id, { status: "IN_PROGRESS" }, true);

  const revised = await jobs.quote(manager, id, {
    ...quote,
    scope: "Replace the edge, add trim and a lining",
    lines: [
      ...lines,
      { description: "Synthetic lining", quantity: 3, unitPrice: "21.50" },
    ],
  });
  assert.equal(revised.revision, 2);
  assert.equal(revised.total.toFixed(2), "199.95");
  assert.equal(revised.lines.length, 3);
  const reopened = await staffJob(id);
  assert.equal(reopened.status, "AWAITING_CUSTOMER_APPROVAL");
  assert.equal(reopened.approvedTotal, null);
  assert.equal(reopened.quotedTotal?.toFixed(2), "199.95");
  await assert.rejects(
    jobs.approve(id, token, { quoteId: first.id, decision: "APPROVED" }),
    /not current/,
  );
  await assert.rejects(
    jobs.change(tech, id, { status: "QUALITY_CHECK" }, true),
    /Invalid status/,
  );
  await jobs.approve(id, token, { quoteId: revised.id, decision: "APPROVED" });
  assert.equal(
    (await jobs.privateJob(id, token)).approvedTotal?.toFixed(2),
    "199.95",
  );
  const history = (await staffJob(id)).quotes;
  assert.deepEqual(
    history.map((q) => [q.revision, q.lines.length, q.approval?.decision]),
    [
      [2, 3, "APPROVED"],
      [1, 2, "APPROVED"],
    ],
  );
  const technician = JSON.stringify(await jobs.detail(tech, id, true));
  assert.doesNotMatch(technician, /"(?:unitPrice|total|deposit|lines)"/);

  const invalid: Record<string, unknown>[] = [
    { deposit: "200.00" },
    { lines: [] },
    {
      lines: Array.from({ length: 51 }, (_, n) => ({
        description: `Line ${n}`,
        quantity: 1,
        unitPrice: "1.00",
      })),
    },
    { lines: [{ description: "Fraction", quantity: 1, unitPrice: "1.234" }] },
    { lines: [{ description: "Nothing", quantity: 0, unitPrice: "1.00" }] },
    {
      lines: [
        { description: "Extra", quantity: 1, unitPrice: "1.00", sku: "x" },
      ],
    },
    // Recorded payments of 20.00 mean the total cannot fall below that.
    {
      deposit: "0.00",
      lines: [{ description: "Cheap", quantity: 1, unitPrice: "10.00" }],
    },
    { currency: "USD" },
  ];
  for (const bad of invalid)
    await assert.rejects(
      async () => jobs.quote(manager, id, { ...quote, ...bad }),
      /Invalid/,
    );
  assert.equal((await staffJob(id)).quotes.length, 2);
});

test("the single-line quote flow is retained and an indicative price change never alters an issued quote", async () => {
  const { job } = await newJob("single");
  await jobs.change(manager, job.id, { status: "ASSESSMENT" });
  const quote = await jobs.quote(manager, job.id, {
    scope: "One line only",
    currency: "KES",
    lines: [
      { description: "Synthetic labour", quantity: 1, unitPrice: "10.00" },
    ],
  });
  assert.equal(quote.total.toFixed(2), "10.00");
  assert.equal(quote.deposit.toFixed(2), "0.00");
  await jobs.editType(manager, serviceTypeId, { indicativePrice: "999.00" });
  assert.equal((await staffJob(job.id)).quotes[0].total.toFixed(2), "10.00");
  await jobs.editType(manager, serviceTypeId, { indicativePrice: null });
});

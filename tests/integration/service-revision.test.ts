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
  itemDescription: "Synthetic custom wig",
  conditionOnIntake: "Made to order",
  instructions: "Build to the captured specification",
  accessories: [],
  collectorName: "Test collector",
};
const original = {
  style: "Bob",
  hairType: "Human hair",
  length: "14 inches",
  texture: "Straight",
  color: "1B",
  cap: "Glueless",
  lace: "HD lace",
};
const amended = { ...original, texture: "Body wave", lace: "Swiss lace front" };
const firstQuote = {
  scope: "Custom bob, 14 inches, straight",
  currency: "KES",
  deposit: "0.00",
  dueAt: "2031-03-10T12:00:00+03:00",
  lines: [{ description: "Custom wig", quantity: 2, unitPrice: "60.20" }],
};
const secondQuote = {
  scope: "Custom bob, 14 inches, body wave with a lace front",
  currency: "KES",
  deposit: "20.00",
  dueAt: "2031-03-14T12:00:00+03:00",
  lines: [
    { description: "Custom wig", quantity: 1, unitPrice: "150.00" },
    { description: "Lace front upgrade", quantity: 1, unitPrice: "25.50" },
  ],
};
const prices =
  /"(?:approvedTotal|quotedTotal|amountPaid|deposit|unitPrice|total|lines)"/;
let manager: Staff, tech: Staff, otherTech: Staff;
let branchA: string, branchB: string, wigTypeId: string, plainTypeId: string;
const typeIds: string[] = [];

async function wigJob(label: string, specification = original) {
  const phone = kenyanPhone();
  const request = await jobs.request({
    name: `Synthetic ${label} ${key}`,
    phone,
    description: "Synthetic custom wig",
    serviceTypeId: wigTypeId,
    branchId: branchA,
    specification,
  });
  const job = await jobs.intake(manager, {
    ...intakeFields,
    itemDescription: `Synthetic wig ${label} ${key}`,
    requestId: request.id,
    verifiedPhone: phone,
  });
  await jobs.change(manager, job.id, { status: "ASSESSMENT" });
  return { job, request };
}
const decide = (
  job: { jobNumber: string; accessToken: string },
  quoteId: string,
  decision: "APPROVED" | "DECLINED",
) => jobs.approve(job.jobNumber, job.accessToken, { quoteId, decision });
// The staff detail is the shape the ERP job card renders.
const staffCard = async (id: string) =>
  (await jobs.detail(manager, id)) as unknown as {
    status: string;
    specification: unknown;
    quotes: { id: string }[];
  };

before(async () => {
  assertTestEnvironment(process.env);
  const org = await db.organisation.create({
    data: { code: `rv-${key}`, name: "Synthetic revision lab" },
  });
  const branches: string[] = [];
  for (const code of ["A", "B"])
    branches.push(
      (
        await db.branch.create({
          data: {
            code: `rv-${code}-${key}`,
            name: `Synthetic revision ${code}`,
            organisationId: org.id,
          },
        })
      ).id,
    );
  [branchA, branchB] = branches as [string, string];
  const permission = await db.permission.upsert({
    where: { code: "services.work" },
    update: {},
    create: { code: "services.work" },
  });
  const role = await db.role.create({
    data: {
      code: `rv-tech-${key}`,
      permissions: { create: { permissionId: permission.id } },
    },
  });
  const staff = async (
    label: string,
    branchId: string,
    permissions: string[],
    work = false,
  ): Promise<Staff> => {
    const user = await db.user.create({
      data: {
        email: `${label}-${key}@example.invalid`,
        name: `Synthetic ${label}`,
        passwordHash: "unusable",
        branchId,
        ...(work ? { roles: { create: { roleId: role.id } } } : {}),
      },
    });
    return { id: user.id, branchId, permissions };
  };
  // Created one at a time: the setup shares a loaded database with other suites.
  manager = await staff("manager", branchA, [
    "services.manage",
    "customers.manage",
  ]);
  tech = await staff("tech", branchA, ["services.work"], true);
  otherTech = await staff("other-tech", branchB, ["services.work"], true);
  const wig = await jobs.newType(manager, {
    name: `Synthetic revision wig ${key}`,
    kind: "CUSTOM_WIG",
  });
  const plain = await jobs.newType(manager, {
    name: `Synthetic revision service ${key}`,
    kind: "SERVICE",
  });
  wigTypeId = wig.id;
  plainTypeId = plain.id;
  typeIds.push(wig.id, plain.id);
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

test("staff amend a custom specification: untouched preferences, the intake record and earlier revisions are kept, and the change is audited", async () => {
  const { job, request } = await wigJob("amend");
  const first = await jobs.quote(manager, job.id, {
    ...firstQuote,
    basedOnRevision: 0,
  });
  assert.deepEqual(first.specification, original);

  const second = await jobs.quote(manager, job.id, {
    ...secondQuote,
    specification: amended,
    basedOnRevision: 1,
  });
  assert.equal(second.revision, 2);
  assert.deepEqual(second.specification, amended);
  assert.equal(second.total.toFixed(2), "175.50");

  // Only the amended fields differ; everything else is carried over untouched.
  for (const untouched of [
    "style",
    "hairType",
    "length",
    "color",
    "cap",
  ] as const)
    assert.equal(
      (second.specification as Record<string, string>)[untouched],
      original[untouched],
    );

  // The earlier revision and the customer's original request are unchanged.
  const stored = await db.jobQuote.findMany({
    where: { jobId: job.id },
    orderBy: { revision: "asc" },
  });
  assert.deepEqual(stored[0]!.specification, original);
  assert.equal(stored[0]!.scope, firstQuote.scope);
  assert.equal(stored[0]!.total.toFixed(2), "120.40");
  assert.deepEqual(
    (await db.serviceRequest.findUniqueOrThrow({ where: { id: request.id } }))
      .specification,
    original,
  );
  // Nothing on the job is replaced until the customer approves.
  assert.deepEqual(
    (await db.serviceJob.findUniqueOrThrow({ where: { id: job.id } }))
      .specification,
    original,
  );

  const audit = await db.auditEvent.findMany({
    where: {
      action: "service.quote.specification_changed",
      entityId: second.id,
    },
  });
  assert.equal(audit.length, 1);
  assert.deepEqual((audit[0]!.details as { changed: unknown }).changed, {
    texture: { from: "Straight", to: "Body wave" },
    lace: { from: "HD lace", to: "Swiss lace front" },
  });
  assert.equal(
    await db.auditEvent.count({
      where: {
        action: "service.quote.specification_changed",
        entityId: first.id,
      },
    }),
    0,
    "a revision that keeps the specification records no change",
  );

  // The customer sees this exact revision: specification, scope, lead time, prices and deposit.
  const card = await jobs.privateJob(job.jobNumber, job.accessToken);
  const current = card.quotes[0]!;
  assert.equal(current.id, second.id);
  assert.deepEqual(current.specification, amended);
  assert.equal(current.scope, secondQuote.scope);
  assert.equal(current.dueAt?.toISOString(), "2031-03-14T09:00:00.000Z");
  assert.equal(current.total.toFixed(2), "175.50");
  assert.equal(current.deposit.toFixed(2), "20.00");
  assert.deepEqual(
    current.lines.map((l) => [
      l.description,
      l.quantity,
      l.unitPrice.toFixed(2),
    ]),
    [
      ["Custom wig", 1, "150.00"],
      ["Lace front upgrade", 1, "25.50"],
    ],
  );
  assert.equal(card.quotes[1]!.id, first.id);
  assert.deepEqual(card.quotes[1]!.specification, original);
  assert.equal(current.approval, null);
});

test("a custom job cannot lose its specification, and only the approved fields are accepted", async () => {
  const { job } = await wigJob("guard");
  await assert.rejects(
    jobs.quote(manager, job.id, { ...firstQuote, specification: {} }),
    /need a specification/,
  );
  for (const bad of [
    { ...original, photo: "unapproved-image" },
    { ...original, texture: "x".repeat(81) },
    { ...original, style: "" },
  ])
    assert.throws(
      () => jobs.quote(manager, job.id, { ...firstQuote, specification: bad }),
      /Invalid request fields/,
    );
  assert.throws(
    () => jobs.quote(manager, job.id, { ...firstQuote, photo: "image" }),
    /Invalid request fields/,
  );
  assert.equal(await db.jobQuote.count({ where: { jobId: job.id } }), 0);

  // Ordinary services are unaffected: no specification is needed, and none is invented.
  const customer = await crm.customer(manager, {
    name: `Synthetic plain ${key}`,
    phone: kenyanPhone(),
  });
  const plain = await jobs.intake(manager, {
    ...intakeFields,
    itemDescription: `Synthetic plain ${key}`,
    customerId: customer.id,
    serviceTypeId: plainTypeId,
  });
  await jobs.change(manager, plain.id, { status: "ASSESSMENT" });
  const quote = await jobs.quote(manager, plain.id, firstQuote);
  assert.equal(quote.specification, null);
});

test("a stale form cannot overwrite a newer revision, and a repeat of the same submission is still safe", async () => {
  const { job } = await wigJob("stale");
  const form = randomUUID();
  const first = await jobs.quote(
    manager,
    job.id,
    { ...firstQuote, basedOnRevision: 0 },
    form,
  );
  // Two people open revision 1 and both amend it.
  const attempts = await Promise.allSettled([
    jobs.quote(manager, job.id, {
      ...secondQuote,
      specification: amended,
      basedOnRevision: 1,
    }),
    jobs.quote(manager, job.id, {
      ...secondQuote,
      specification: { ...original, color: "Natural black" },
      basedOnRevision: 1,
    }),
  ]);
  assert.equal(attempts.filter((a) => a.status === "fulfilled").length, 1);
  const rejected = attempts.find(
    (a) => a.status === "rejected",
  ) as PromiseRejectedResult;
  assert.match(String(rejected.reason), /newer quote revision/);
  assert.equal(await db.jobQuote.count({ where: { jobId: job.id } }), 2);
  assert.equal(
    await db.auditEvent.count({
      where: {
        action: "service.quote.specification_changed",
        entityId: {
          in: (
            await db.jobQuote.findMany({
              where: { jobId: job.id },
              select: { id: true },
            })
          ).map((q) => q.id),
        },
      },
    }),
    1,
  );
  // Resubmitting the original form returns that revision instead of failing as stale.
  assert.equal(
    (
      await jobs.quote(
        manager,
        job.id,
        { ...firstQuote, basedOnRevision: 0 },
        form,
      )
    ).id,
    first.id,
  );
  assert.equal(await db.jobQuote.count({ where: { jobId: job.id } }), 2);
  // Callers that do not name a revision keep working.
  const third = await jobs.quote(manager, job.id, secondQuote);
  assert.equal(third.revision, 3);
});

test("work cannot progress on a stale or unapproved revision, and the workshop sees only the current approved instructions", async () => {
  const { job } = await wigJob("workshop");
  const first = await jobs.quote(manager, job.id, firstQuote);
  await jobs.assign(manager, job.id, { userId: tech.id });

  // Before approval the workshop has no instructions to follow.
  const unapproved = await jobs.detail(tech, job.id, true);
  assert.deepEqual(unapproved.quotes, []);
  assert.ok(!("specification" in unapproved));
  await assert.rejects(
    jobs.change(tech, job.id, { status: "IN_PROGRESS" }, true),
    /approval|Invalid status/,
  );

  await decide(job, first.id, "APPROVED");
  const approved = await jobs.detail(tech, job.id, true);
  assert.equal(approved.quotes.length, 1);
  assert.equal(approved.quotes[0]!.revision, 1);
  assert.deepEqual(approved.quotes[0]!.specification, original);
  assert.equal(approved.quotes[0]!.scope, firstQuote.scope);
  assert.ok(!("specification" in approved));
  assert.doesNotMatch(JSON.stringify(approved), prices);
  await jobs.change(tech, job.id, { status: "IN_PROGRESS" }, true);

  // A material change after approval stops work and hides the superseded instructions.
  const second = await jobs.quote(manager, job.id, {
    ...secondQuote,
    specification: amended,
    basedOnRevision: 1,
  });
  const held = await jobs.detail(tech, job.id, true);
  assert.equal(held.status, "AWAITING_CUSTOMER_APPROVAL");
  assert.deepEqual(held.quotes, []);
  const queue = (await jobs.list(tech, {}, true)).items.find(
    (j) => j.id === job.id,
  );
  assert.deepEqual(queue, held);
  for (const view of [held, queue])
    assert.doesNotMatch(
      JSON.stringify(view),
      /Body wave|Swiss lace|Straight|HD lace|body wave/,
    );
  await assert.rejects(
    jobs.change(tech, job.id, { status: "QUALITY_CHECK" }, true),
    /Invalid status/,
  );
  await assert.rejects(
    jobs.change(tech, job.id, { status: "IN_PROGRESS" }, true),
    /Invalid status/,
  );
  await assert.rejects(
    jobs.material(
      tech,
      job.id,
      {
        variantId: randomUUID(),
        locationId: randomUUID(),
        quantity: 1,
        reference: `stale-${key}`,
      },
      true,
    ),
    /approved work/,
  );
  await assert.rejects(
    jobs.quality(tech, job.id, { passed: true, notes: "Stale pass" }, true),
    /not awaiting quality check/,
  );
  // The customer cannot approve the earlier revision any more; the current one is required.
  await assert.rejects(decide(job, first.id, "APPROVED"), /not current/);
  assert.equal(
    (await db.serviceJob.findUniqueOrThrow({ where: { id: job.id } })).status,
    "AWAITING_CUSTOMER_APPROVAL",
  );
  await assert.rejects(jobs.detail(otherTech, job.id, true), /not found/i);

  // Declining the revision keeps work stopped and the workshop view empty.
  await decide(job, second.id, "DECLINED");
  const declined = await jobs.detail(tech, job.id, true);
  assert.equal(declined.status, "ASSESSMENT");
  assert.deepEqual(declined.quotes, []);
  await assert.rejects(
    jobs.change(tech, job.id, { status: "IN_PROGRESS" }, true),
    /Invalid status/,
  );

  // A fresh revision approved by the customer is what staff and the workshop then both see.
  const third = await jobs.quote(manager, job.id, {
    ...secondQuote,
    specification: amended,
    basedOnRevision: 2,
  });
  await decide(job, third.id, "APPROVED");
  await jobs.settlement(manager, job.id, {
    amount: "20.00",
    currency: "KES",
    reference: `rv-deposit-${key}-${job.id}`,
  });
  const staffView = await staffCard(job.id);
  const workshop = await jobs.detail(tech, job.id, true);
  assert.equal(staffView.status, "APPROVED");
  assert.equal(staffView.quotes[0]!.id, third.id);
  assert.deepEqual(staffView.specification, amended);
  assert.equal(workshop.quotes.length, 1);
  assert.equal(workshop.quotes[0]!.revision, 3);
  assert.deepEqual(workshop.quotes[0]!.specification, amended);
  assert.equal(workshop.quotes[0]!.scope, secondQuote.scope);
  assert.doesNotMatch(JSON.stringify(workshop), prices);
  assert.equal(
    (await jobs.change(tech, job.id, { status: "IN_PROGRESS" }, true)).status,
    "IN_PROGRESS",
  );
  assert.equal(
    (
      await db.serviceJob.findUniqueOrThrow({ where: { id: job.id } })
    ).dueAt?.toISOString(),
    "2031-03-14T09:00:00.000Z",
  );
});

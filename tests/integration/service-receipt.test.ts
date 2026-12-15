import "reflect-metadata";
import assert from "node:assert/strict";
import { createHash, randomBytes, randomInt, randomUUID } from "node:crypto";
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
const intakeFields = {
  itemDescription: "Synthetic unit",
  conditionOnIntake: "Synthetic frayed edge",
  instructions: "Repair the edge",
  accessories: [],
  collectorName: "Test collector",
};
const exampleQuote = {
  scope: "Replace the synthetic edge only",
  currency: "KES",
  deposit: "0.00",
  lines: [{ description: "Test labour", quantity: 2, unitPrice: "60.20" }],
};
let manager: Staff, colleague: Staff, otherManager: Staff;
let branchA: string, branchB: string, serviceTypeId: string, wigTypeId: string;
const typeIds: string[] = [];
const sha = (value: string) => createHash("sha256").update(value).digest("hex");

async function newJob(label: string, extra: Record<string, unknown> = {}) {
  const customer = await crm.customer(manager, {
    name: `Synthetic ${label} ${key}`,
    phone: kenyanPhone(),
  });
  return jobs.intake(manager, {
    ...intakeFields,
    itemDescription: `Synthetic unit ${label} ${key}`,
    customerId: customer.id,
    serviceTypeId,
    ...extra,
  });
}
async function awaitingApproval(label: string) {
  const job = await newJob(label);
  await jobs.change(manager, job.id, { status: "ASSESSMENT" });
  const quote = await jobs.quote(manager, job.id, exampleQuote);
  return { job, quote };
}
const notFound = /Record not found/;

before(async () => {
  assertTestEnvironment(process.env);
  const org = await db.organisation.create({
    data: { code: `sr-${key}`, name: "Synthetic receipt lab" },
  });
  const [a, b] = await Promise.all(
    ["A", "B"].map((code) =>
      db.branch.create({
        data: {
          code: `sr-${code}-${key}`,
          name: `Synthetic receipt ${code}`,
          organisationId: org.id,
        },
      }),
    ),
  );
  branchA = a.id;
  branchB = b.id;
  const permission = await db.permission.upsert({
    where: { code: "services.manage" },
    update: {},
    create: { code: "services.manage" },
  });
  const role = await db.role.create({
    data: {
      code: `sr-manage-${key}`,
      permissions: { create: { permissionId: permission.id } },
    },
  });
  const staff = async (label: string, branchId: string): Promise<Staff> => {
    const user = await db.user.create({
      data: {
        email: `${label}-${key}@example.invalid`,
        name: `Synthetic ${label}`,
        passwordHash: "unusable",
        branchId,
        roles: { create: { roleId: role.id } },
      },
    });
    return {
      id: user.id,
      branchId,
      permissions: ["services.manage", "customers.manage"],
    };
  };
  [manager, colleague, otherManager] = await Promise.all([
    staff("manager", branchA),
    staff("colleague", branchA),
    staff("other-manager", branchB),
  ]);
  const [service, wig] = await Promise.all([
    jobs.newType(manager, {
      name: `Synthetic receipt service ${key}`,
      kind: "SERVICE",
    }),
    jobs.newType(manager, {
      name: `Synthetic receipt wig ${key}`,
      kind: "CUSTOM_WIG",
    }),
  ]);
  serviceTypeId = service.id;
  wigTypeId = wig.id;
  typeIds.push(service.id, wig.id);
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

test("a customer opens and approves a job by its readable number, and the former job id still works", async () => {
  const { job, quote } = await awaitingApproval("number lookup");
  const other = await newJob("other receipt");
  assert.match(job.jobNumber, /^JOB-[0-9A-F]{16}$/);

  for (const reference of [
    job.jobNumber,
    job.jobNumber.toLowerCase(),
    ` ${job.jobNumber} `,
    job.id,
  ]) {
    const card = await jobs.privateJob(reference, job.accessToken);
    assert.equal(card.id, job.id, reference);
    assert.equal(card.jobNumber, job.jobNumber);
    assert.equal(card.quotes[0]!.id, quote.id);
  }

  // The private code is still required, and a number never opens another receipt's job.
  const wrongCode = randomBytes(32).toString("base64url");
  for (const [reference, code] of [
    [job.jobNumber, wrongCode],
    [job.id, wrongCode],
    [job.jobNumber, other.accessToken],
    [other.jobNumber, job.accessToken],
    [`JOB-${"0".repeat(16)}`, job.accessToken],
    [randomUUID(), job.accessToken],
    [job.jobNumber, undefined],
    [job.jobNumber, "short"],
  ] as [string, string | undefined][])
    await assert.rejects(
      jobs.privateJob(reference, code),
      notFound,
      `${reference} ${code ?? "no code"}`,
    );
  for (const malformed of ["JOB-XYZ", job.jobNumber.slice(0, -1), "", "REQ-1"])
    await assert.rejects(
      jobs.privateJob(malformed, job.accessToken),
      /Invalid request fields/,
      malformed,
    );

  // Approval resolves the number to the canonical job and keeps the token and quote checks.
  const decision = { quoteId: quote.id, decision: "APPROVED" as const };
  for (const [reference, code] of [
    [job.jobNumber, wrongCode],
    [job.jobNumber, other.accessToken],
    [other.jobNumber, job.accessToken],
    [`JOB-${"1".repeat(16)}`, job.accessToken],
  ] as [string, string][])
    await assert.rejects(
      jobs.approve(reference, code, decision),
      notFound,
      `${reference}`,
    );
  assert.equal(
    (await db.serviceJob.findUniqueOrThrow({ where: { id: job.id } })).status,
    "AWAITING_CUSTOMER_APPROVAL",
  );
  assert.equal(
    await db.customerApproval.count({ where: { quoteId: quote.id } }),
    0,
  );
  await assert.rejects(
    jobs.approve(job.jobNumber, job.accessToken, {
      quoteId: randomUUID(),
      decision: "APPROVED",
    }),
    /not current/,
  );

  const approved = await jobs.approve(
    job.jobNumber.toLowerCase(),
    job.accessToken,
    decision,
  );
  assert.deepEqual(approved, { quoteId: quote.id, decision: "APPROVED" });
  const row = await db.serviceJob.findUniqueOrThrow({ where: { id: job.id } });
  assert.equal(row.status, "APPROVED");
  assert.equal(row.approvedTotal?.toFixed(2), "120.40");
  // Repeating through the former id is the same decision, not a second approval.
  assert.deepEqual(
    await jobs.approve(job.id, job.accessToken, decision),
    approved,
  );
  assert.equal(
    await db.customerApproval.count({ where: { quoteId: quote.id } }),
    1,
  );
  const audit = await db.auditEvent.findMany({
    where: { entityType: "JobQuote", entityId: quote.id },
  });
  assert.equal(audit.length, 1);
  assert.equal((audit[0]!.details as { jobId: string }).jobId, job.id);
});

test("a custom request keeps its captured specification through a revised quote and the customer's approval", async () => {
  const phone = kenyanPhone();
  const specification = {
    style: "Bob",
    length: "14 inches",
    color: "1B",
    cap: "Glueless",
  };
  assert.throws(
    () =>
      jobs.request({
        name: "Synthetic wig requester",
        phone,
        description: "Synthetic custom wig",
        serviceTypeId: wigTypeId,
        branchId: branchA,
        specification: { ...specification, photo: "unapproved-image" },
      }),
    /Invalid request fields/,
  );
  assert.throws(
    () =>
      jobs.request({
        name: "Synthetic wig requester",
        phone,
        description: "Synthetic custom wig",
        serviceTypeId: wigTypeId,
        branchId: branchA,
        specification,
        photo: "unapproved-image",
      }),
    /Invalid request fields/,
  );
  await assert.rejects(
    jobs.request({
      name: "Synthetic wig requester",
      phone,
      description: "Synthetic custom wig",
      serviceTypeId: wigTypeId,
      branchId: branchA,
    }),
    /need a specification/,
  );
  const request = await jobs.request({
    name: "Synthetic wig requester",
    phone,
    description: "Synthetic custom wig",
    serviceTypeId: wigTypeId,
    branchId: branchA,
    specification,
  });
  const job = await jobs.intake(manager, {
    ...intakeFields,
    requestId: request.id,
    verifiedPhone: phone,
  });
  const captured = await db.serviceJob.findUniqueOrThrow({
    where: { id: job.id },
  });
  assert.deepEqual(captured.specification, specification);

  await jobs.change(manager, job.id, { status: "ASSESSMENT" });
  const first = await jobs.quote(manager, job.id, exampleQuote);
  assert.deepEqual(first.specification, specification);

  const revisedSpecification = {
    ...specification,
    length: "16 inches",
    lace: "Swiss lace front",
  };
  const revised = await jobs.quote(manager, job.id, {
    scope: "Revised scope: 16 inch bob with a lace front",
    specification: revisedSpecification,
    currency: "KES",
    deposit: "0.00",
    lines: [
      {
        description: "Custom wig construction",
        quantity: 1,
        unitPrice: "150.00",
      },
      { description: "Lace front upgrade", quantity: 1, unitPrice: "25.50" },
    ],
  });
  assert.equal(revised.revision, 2);
  assert.equal(revised.total.toFixed(2), "175.50");

  const card = await jobs.privateJob(job.jobNumber, job.accessToken);
  assert.deepEqual(
    card.quotes.map((q) => [q.revision, q.scope]),
    [
      [2, "Revised scope: 16 inch bob with a lace front"],
      [1, exampleQuote.scope],
    ],
  );
  assert.deepEqual(card.quotes[0]!.specification, revisedSpecification);
  assert.deepEqual(card.quotes[1]!.specification, specification);
  assert.equal(card.quotes[0]!.lines.length, 2);
  assert.ok(!JSON.stringify(card).includes("photo"));

  await assert.rejects(
    jobs.approve(job.jobNumber, job.accessToken, {
      quoteId: first.id,
      decision: "APPROVED",
    }),
    /not current/,
  );
  await jobs.approve(job.jobNumber, job.accessToken, {
    quoteId: revised.id,
    decision: "APPROVED",
  });
  const approved = await db.serviceJob.findUniqueOrThrow({
    where: { id: job.id },
  });
  assert.equal(approved.status, "APPROVED");
  assert.equal(approved.approvedTotal?.toFixed(2), "175.50");
  assert.deepEqual(approved.specification, revisedSpecification);
  assert.equal(await db.jobQuote.count({ where: { jobId: job.id } }), 2);
});

test("repeating a walk-in intake with the same form key records one job, one custody entry and one notice event", async () => {
  const customer = await crm.customer(manager, {
    name: `Synthetic idempotent ${key}`,
    phone: kenyanPhone(),
  });
  const data = {
    ...intakeFields,
    itemDescription: `Synthetic idempotent ${key}`,
    customerId: customer.id,
    serviceTypeId,
  };
  const form = randomUUID();
  const results = await Promise.all(
    Array.from({ length: 6 }, () => jobs.intake(manager, data, form)),
  );
  assert.equal(new Set(results.map((r) => r.id)).size, 1);
  const first = results.filter((r) => "accessToken" in r);
  assert.equal(first.length, 1);
  const token = (first[0] as { accessToken: string }).accessToken;
  for (const repeat of results.filter((r) => !("accessToken" in r))) {
    assert.equal((repeat as { repeated: boolean }).repeated, true);
    assert.ok(!JSON.stringify(repeat).includes(token));
  }
  const id = results[0]!.id;
  assert.equal(
    await db.serviceJob.count({ where: { customerId: customer.id } }),
    1,
  );
  assert.equal(await db.jobCustodyEvent.count({ where: { jobId: id } }), 1);
  assert.equal(await db.jobStatusHistory.count({ where: { jobId: id } }), 1);
  assert.equal(
    await db.outboxEvent.count({
      where: { aggregateId: id, type: "ServiceJobCreated" },
    }),
    1,
  );

  // The record keeps only a digest of the fields and the job id: no private code or code hash.
  const record = await db.idempotencyKey.findUniqueOrThrow({
    where: {
      scope_key: {
        scope: `operations.intake:${branchA}:${manager.id}`,
        key: form,
      },
    },
  });
  const stored = JSON.stringify(record);
  assert.deepEqual(Object.keys(record.response as object).sort(), [
    "digest",
    "recordId",
  ]);
  assert.equal((record.response as { recordId: string }).recordId, id);
  assert.ok(!stored.includes(token));
  assert.ok(!stored.includes(sha(token)));
  assert.ok(!stored.includes("accessToken"));

  // A later repeat still returns the job without its code; the receipt code still opens it once.
  const later = await jobs.intake(manager, data, form);
  assert.equal(later.id, id);
  assert.ok(!("accessToken" in later));
  assert.equal((await jobs.privateJob(later.jobNumber, token)).id, id);

  // The key is only for identical fields, and is scoped to the branch and the staff member.
  await assert.rejects(
    jobs.intake(manager, { ...data, instructions: "Something else" }, form),
    /different fields/,
  );
  const mine = await jobs.intake(colleague, data, form);
  assert.notEqual(mine.id, id);
  assert.ok("accessToken" in mine);
  await assert.rejects(
    jobs.intake(otherManager, data, form),
    /Record not found/,
  );
  // Without a key, callers behave as before: each call is its own intake.
  await jobs.intake(manager, data);
  await jobs.intake(manager, data);
  assert.equal(
    await db.serviceJob.count({ where: { customerId: customer.id } }),
    4,
  );
  await assert.rejects(
    jobs.intake(manager, data, "not-a-key"),
    /Invalid request fields/,
  );
});

test("a repeated intake from a customer's request returns the job instead of a conflict", async () => {
  const phone = kenyanPhone();
  const request = await jobs.request({
    name: "Synthetic repeat requester",
    phone,
    description: "Synthetic service",
    serviceTypeId,
    branchId: branchA,
  });
  const data = { ...intakeFields, requestId: request.id, verifiedPhone: phone };
  const form = randomUUID();
  const results = await Promise.all(
    [0, 1, 2].map(() => jobs.intake(manager, data, form)),
  );
  assert.equal(new Set(results.map((r) => r.id)).size, 1);
  assert.equal(results.filter((r) => "accessToken" in r).length, 1);
  assert.equal(
    await db.serviceJob.count({ where: { requestId: request.id } }),
    1,
  );
  assert.equal(
    await db.jobCustodyEvent.count({ where: { jobId: results[0]!.id } }),
    1,
  );
  assert.equal(
    (await db.serviceRequest.findUniqueOrThrow({ where: { id: request.id } }))
      .status,
    "RECEIVED",
  );
  // Another form for the same request is still a conflict, so the request cannot be received twice.
  await assert.rejects(
    jobs.intake(manager, data, randomUUID()),
    /Request unavailable/,
  );
  await assert.rejects(jobs.intake(manager, data), /Request unavailable/);
});

test("HTTP journey: private lookup and approval by job number, wrong code and receipt rejected, retried intake issues one receipt", async () => {
  const { makeApp } = await import("../../apps/api/src/application");
  const { job, quote } = await awaitingApproval("http journey");
  const other = await newJob("http other receipt");
  const lead = randomBytes(32).toString("base64url");
  await db.staffSession.create({
    data: {
      userId: manager.id,
      tokenHash: tokenHash(lead),
      expiresAt: new Date(Date.now() + 60_000),
    },
  });
  const app = await makeApp();
  try {
    await app.listen(0, "127.0.0.1");
    const base = `${await app.getUrl()}/api/v1`;
    const open = (reference: string, code?: string) =>
      fetch(`${base}/service-jobs/${encodeURIComponent(reference)}`, {
        headers: code ? { "X-Service-Token": code } : {},
      });
    const decide = (
      reference: string,
      code: string | undefined,
      body: object,
    ) =>
      fetch(`${base}/service-jobs/${encodeURIComponent(reference)}/approvals`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(code ? { "X-Service-Token": code } : {}),
        },
        body: JSON.stringify(body),
      });
    const wrong = randomBytes(32).toString("base64url");

    for (const reference of [job.jobNumber, job.id]) {
      const response = await open(reference, job.accessToken);
      assert.equal(response.status, 200, reference);
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      const text = await response.text();
      assert.ok(text.includes(job.jobNumber));
      assert.ok(!text.includes(job.accessToken));
      assert.ok(!text.includes("tokenHash"));
    }
    assert.equal((await open(job.jobNumber)).status, 404);
    assert.equal((await open(job.jobNumber, wrong)).status, 404);
    assert.equal((await open(job.jobNumber, other.accessToken)).status, 404);
    assert.equal((await open(other.jobNumber, job.accessToken)).status, 404);
    assert.equal((await open("JOB-XYZ", job.accessToken)).status, 400);

    const body = { quoteId: quote.id, decision: "APPROVED" };
    assert.equal((await decide(job.jobNumber, undefined, body)).status, 404);
    assert.equal((await decide(job.jobNumber, wrong, body)).status, 404);
    assert.equal(
      (await decide(job.jobNumber, other.accessToken, body)).status,
      404,
    );
    assert.equal(
      (await decide(other.jobNumber, job.accessToken, body)).status,
      404,
    );
    assert.equal(
      (await decide(job.jobNumber, job.accessToken, { ...body, extra: 1 }))
        .status,
      400,
    );
    assert.equal(
      (await db.serviceJob.findUniqueOrThrow({ where: { id: job.id } })).status,
      "AWAITING_CUSTOMER_APPROVAL",
    );
    const approved = await decide(job.jobNumber, job.accessToken, body);
    assert.equal(approved.status, 201);
    assert.deepEqual(await approved.json(), {
      quoteId: quote.id,
      decision: "APPROVED",
    });
    assert.equal((await decide(job.id, job.accessToken, body)).status, 201);
    assert.equal(
      await db.customerApproval.count({ where: { quoteId: quote.id } }),
      1,
    );
    const afterwards = await open(job.jobNumber, job.accessToken);
    assert.equal(
      ((await afterwards.json()) as { status: string }).status,
      "APPROVED",
    );

    // Staff intake: the same form key returns the same job and issues the code only once.
    const customer = await crm.customer(manager, {
      name: `Synthetic http intake ${key}`,
      phone: kenyanPhone(),
    });
    const form = randomUUID();
    const post = (header?: string) =>
      fetch(`${base}/admin/service-jobs`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${lead}`,
          ...(header ? { "Idempotency-Key": header } : {}),
        },
        body: JSON.stringify({
          ...intakeFields,
          customerId: customer.id,
          serviceTypeId,
        }),
      });
    const posts = await Promise.all([post(form), post(form), post(form)]);
    assert.deepEqual(
      posts.map((p) => p.status),
      [201, 201, 201],
    );
    const bodies = (await Promise.all(posts.map((p) => p.json()))) as {
      id: string;
      accessToken?: string;
      repeated?: boolean;
    }[];
    assert.equal(new Set(bodies.map((b) => b.id)).size, 1);
    const issued = bodies.filter((b) => b.accessToken);
    assert.equal(issued.length, 1);
    assert.equal(bodies.filter((b) => b.repeated).length, 2);
    assert.equal(
      await db.serviceJob.count({ where: { customerId: customer.id } }),
      1,
    );
    assert.equal(
      await db.jobCustodyEvent.count({ where: { jobId: bodies[0]!.id } }),
      1,
    );
    assert.equal((await post("not-a-key")).status, 400);
    assert.equal((await post()).status, 201);
    assert.equal(
      await db.serviceJob.count({ where: { customerId: customer.id } }),
      2,
    );
  } finally {
    await app.close();
  }
});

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
const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const acknowledgement = `Synthetic acknowledgement ${key}`;
const unavailable = /Collection receipt needs full settlement/;
const notFound = /Record not found/;
let desk: Staff, technician: Staff, otherDesk: Staff;
let branchA: string, branchB: string, serviceTypeId: string;
const typeIds: string[] = [];

type Issued = { id: string; jobNumber: string; accessToken: string };

async function intake(label: string) {
  const phone = kenyanPhone();
  const customer = await crm.customer(desk, {
    name: `Synthetic collection ${label} ${key}`,
    phone,
  });
  const job = await jobs.intake(desk, {
    itemDescription: `Synthetic unit ${label} ${key}`,
    conditionOnIntake: "Synthetic loose weft",
    instructions: "Repair the synthetic weft",
    accessories: [],
    collectorName: `Synthetic collector ${key}`,
    customerId: customer.id,
    serviceTypeId,
  });
  return { job, phone };
}

type Line = { description: string; quantity: number; unitPrice: string };

// Approved by the customer, worked and passed QC; any deposit is the only settlement so far.
async function workedThrough(job: Issued, quoteId: string, deposit?: string) {
  await jobs.approve(job.jobNumber, job.accessToken, {
    quoteId,
    decision: "APPROVED",
  });
  await jobs.assign(desk, job.id, { userId: technician.id });
  if (deposit)
    await jobs.settlement(desk, job.id, {
      amount: deposit,
      currency: "KES",
      reference: `SYN-DEP-${key}`,
    });
  await jobs.change(desk, job.id, { status: "IN_PROGRESS" });
  await jobs.change(desk, job.id, { status: "QUALITY_CHECK" });
  await jobs.quality(desk, job.id, {
    passed: true,
    notes: "Synthetic weft holds",
  });
}

async function readyWith(label: string, lines: Line[]) {
  const { job } = await intake(label);
  await jobs.change(desk, job.id, { status: "ASSESSMENT" });
  const quote = await jobs.quote(desk, job.id, {
    scope: `Synthetic ${label}`,
    currency: "KES",
    lines,
  });
  await workedThrough(job, quote.id);
  return job;
}

// Revision 1 is replaced by revision 2 before the customer decides, so only revision 2 is approved.
async function readyForCollection(label: string) {
  const { job, phone } = await intake(label);
  await jobs.change(desk, job.id, { status: "ASSESSMENT" });
  await jobs.quote(desk, job.id, {
    scope: "Replaced first estimate",
    currency: "KES",
    lines: [
      {
        description: "Replaced estimate line",
        quantity: 1,
        unitPrice: "99.00",
      },
    ],
  });
  const quote = await jobs.quote(desk, job.id, {
    scope: "Re-sew the synthetic weft and refresh the edge",
    currency: "KES",
    deposit: "20.00",
    basedOnRevision: 1,
    lines: [
      { description: "Synthetic weft repair", quantity: 2, unitPrice: "60.20" },
      { description: "Synthetic edge thread", quantity: 1, unitPrice: "15.35" },
    ],
  });
  await workedThrough(job, quote.id, "100.00");
  return { job, quote, phone };
}

async function handOver(job: Issued) {
  return jobs.handover(desk, job.id, {
    collectorName: `synthetic COLLECTOR ${key}`,
    verificationMethod: "IN_PERSON",
    acknowledgement,
    receiptToken: job.accessToken,
  });
}

before(async () => {
  assertTestEnvironment(process.env);
  const org = await db.organisation.create({
    data: { code: `sc-${key}`, name: "Synthetic collection lab" },
  });
  const [a, b] = await Promise.all(
    ["A", "B"].map((code) =>
      db.branch.create({
        data: {
          code: `sc-${code}-${key}`,
          name: `Synthetic collection ${code}`,
          organisationId: org.id,
        },
      }),
    ),
  );
  branchA = a.id;
  branchB = b.id;
  const role = async (code: string, permissions: string[]) => {
    const rows = await Promise.all(
      permissions.map((permission) =>
        db.permission.upsert({
          where: { code: permission },
          update: {},
          create: { code: permission },
        }),
      ),
    );
    return db.role.create({
      data: {
        code: `sc-${code}-${key}`,
        permissions: {
          create: rows.map((p) => ({ permissionId: p.id })),
        },
      },
    });
  };
  const [deskRole, benchRole] = await Promise.all([
    role("desk", ["services.manage", "customers.manage"]),
    role("bench", ["services.work"]),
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
  [desk, technician, otherDesk] = await Promise.all([
    staff("desk", branchA, deskRole.id, [
      "services.manage",
      "customers.manage",
    ]),
    staff("bench", branchA, benchRole.id, ["services.work"]),
    staff("other-desk", branchB, deskRole.id, [
      "services.manage",
      "customers.manage",
    ]),
  ]);
  const service = await jobs.newType(desk, {
    name: `Synthetic collection service ${key}`,
    kind: "SERVICE",
  });
  serviceTypeId = service.id;
  typeIds.push(service.id);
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

test("a fully settled, verified handover issues a collection receipt of the approved revision with exact totals and no private details", async () => {
  const { job, quote, phone } = await readyForCollection("receipt");

  // Ready, part-paid and not yet handed over: there is nothing to print.
  await assert.rejects(jobs.collectionReceipt(desk, job.id), unavailable);
  await jobs.settlement(desk, job.id, {
    amount: "35.75",
    currency: "KES",
    reference: `SYN-BAL-${key}`,
  });
  await assert.rejects(jobs.collectionReceipt(desk, job.id), unavailable);
  await handOver(job);

  const receipt = await jobs.collectionReceipt(desk, job.id);
  const handover = await db.jobHandover.findUniqueOrThrow({
    where: { jobId: job.id },
  });
  const approval = await db.customerApproval.findUniqueOrThrow({
    where: { quoteId: quote.id },
  });
  const settlements = await db.jobSettlement.findMany({
    where: { jobId: job.id },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  assert.deepEqual(receipt, {
    jobNumber: job.jobNumber,
    itemDescription: `Synthetic unit receipt ${key}`,
    currency: "KES",
    quote: {
      revision: 2,
      scope: "Re-sew the synthetic weft and refresh the edge",
      specification: null,
      approvedAt: approval.createdAt.toISOString(),
      // A fixed order (by description), not the order the rows happen to be stored in.
      lines: [
        {
          description: "Synthetic edge thread",
          quantity: 1,
          unitPrice: "15.35",
          lineTotal: "15.35",
        },
        {
          description: "Synthetic weft repair",
          quantity: 2,
          unitPrice: "60.20",
          lineTotal: "120.40",
        },
      ],
      total: "135.75",
    },
    payments: settlements.map((s) => ({
      amount: s.amount.toFixed(2),
      paidAt: s.createdAt.toISOString(),
    })),
    paymentCount: 2,
    paid: "135.75",
    balance: "0.00",
    collectedBy: `synthetic COLLECTOR ${key}`,
    collectedAt: handover.createdAt.toISOString(),
  });
  assert.deepEqual(
    receipt.payments.map((p) => p.amount),
    ["100.00", "35.75"],
  );

  // The receipt carries no access code, verification detail, contact or internal identifier.
  const text = JSON.stringify(receipt);
  for (const secret of [
    job.accessToken,
    sha(job.accessToken),
    job.id,
    quote.id,
    desk.id,
    technician.id,
    phone,
    acknowledgement,
    "IN_PERSON",
    `SYN-DEP-${key}`,
    `SYN-BAL-${key}`,
    "Replaced",
    "tokenHash",
    "deposit",
  ])
    assert.ok(!text.includes(secret), secret);

  // Settlements, the approved revision and the handover are immutable, and the receipt carries no
  // label staff can edit later: renaming the service type leaves a reprint identical.
  await jobs.editType(desk, serviceTypeId, {
    name: `Synthetic renamed service ${key}`,
  });
  assert.deepEqual(await jobs.collectionReceipt(desk, job.id), receipt);
});

test("a zero approved total and a balance settled in more than 100 parts both reconcile from every settlement row", async () => {
  // A zero total completes with no settlement; its receipt says so instead of inventing a payment.
  const free = await readyWith("zero total", [
    { description: "Synthetic goodwill check", quantity: 1, unitPrice: "0.00" },
  ]);
  await handOver(free);
  const zero = await jobs.collectionReceipt(desk, free.id);
  assert.deepEqual(
    {
      total: zero.quote.total,
      payments: zero.payments,
      paymentCount: zero.paymentCount,
      paid: zero.paid,
      balance: zero.balance,
    },
    {
      total: "0.00",
      payments: [],
      paymentCount: 0,
      paid: "0.00",
      balance: "0.00",
    },
  );
  assert.equal(await db.jobSettlement.count({ where: { jobId: free.id } }), 0);

  // 101 settlements of 1.00: the listing stops at 100, the totals do not.
  const bulk = await readyWith("bulk", [
    { description: "Synthetic bulk repair", quantity: 1, unitPrice: "101.00" },
  ]);
  for (let n = 1; n <= 101; n++)
    await jobs.settlement(desk, bulk.id, {
      amount: "1.00",
      currency: "KES",
      reference: `SYN-BULK-${n}`,
    });
  await assert.rejects(jobs.collectionReceipt(desk, bulk.id), unavailable);
  await handOver(bulk);
  const many = await jobs.collectionReceipt(desk, bulk.id);
  assert.equal(many.paymentCount, 101);
  assert.equal(many.payments.length, 100);
  assert.equal(many.paid, "101.00");
  assert.equal(many.balance, "0.00");
  assert.equal(many.quote.total, "101.00");
  // The staff job card's capped settlement history would add up to only 100.00.
  const card = (await jobs.detail(desk, bulk.id)) as unknown as {
    settlements: unknown[];
  };
  assert.equal(card.settlements.length, 100);
});

test("only a completed, settled handover in the caller's own branch has a collection receipt", async () => {
  const { job } = await readyForCollection("scope");
  await jobs.settlement(desk, job.id, {
    amount: "35.75",
    currency: "KES",
    reference: `SYN-SCOPE-${key}`,
  });
  await handOver(job);
  assert.equal(
    (await jobs.collectionReceipt(desk, job.id)).jobNumber,
    job.jobNumber,
  );
  await assert.rejects(jobs.collectionReceipt(otherDesk, job.id), notFound);
  await assert.rejects(jobs.collectionReceipt(desk, randomUUID()), notFound);
  await assert.rejects(
    jobs.collectionReceipt(desk, job.jobNumber),
    /Invalid request fields/,
  );

  // An item returned unpaid after cancellation has a handover but was never settled.
  const { job: returned } = await intake("cancelled return");
  await jobs.change(desk, returned.id, {
    status: "CANCELLED",
    reason: "Synthetic customer withdrew",
  });
  await handOver(returned);
  assert.equal(
    (await db.serviceJob.findUniqueOrThrow({ where: { id: returned.id } }))
      .status,
    "CANCELLED",
  );
  assert.ok(await db.jobHandover.findUnique({ where: { jobId: returned.id } }));
  await assert.rejects(jobs.collectionReceipt(desk, returned.id), unavailable);

  // An open job that has not been priced or paid has none either.
  const { job: open } = await intake("open");
  await assert.rejects(jobs.collectionReceipt(desk, open.id), unavailable);
});

test("HTTP: the collection receipt is for service desk staff of the job's branch, after completion, and is never cached", async () => {
  const { makeApp } = await import("../../apps/api/src/application");
  const { job } = await readyForCollection("http");
  const session = async (staff: Staff) => {
    const token = randomBytes(32).toString("base64url");
    await db.staffSession.create({
      data: {
        userId: staff.id,
        tokenHash: tokenHash(token),
        expiresAt: new Date(Date.now() + 120_000),
      },
    });
    return token;
  };
  const [deskToken, benchToken, otherToken] = await Promise.all([
    session(desk),
    session(technician),
    session(otherDesk),
  ]);
  const app = await makeApp();
  try {
    await app.listen(0, "127.0.0.1");
    const base = `${await app.getUrl()}/api/v1`;
    const read = (reference: string, token?: string) =>
      fetch(
        `${base}/admin/service-jobs/${encodeURIComponent(reference)}/collection-receipt`,
        { headers: token ? { Authorization: `Bearer ${token}` } : {} },
      );

    // Ready for collection but not yet settled and handed over.
    assert.equal((await read(job.id, deskToken)).status, 409);
    await jobs.settlement(desk, job.id, {
      amount: "35.75",
      currency: "KES",
      reference: `SYN-HTTP-${key}`,
    });
    await handOver(job);

    const ok = await read(job.id, deskToken);
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get("cache-control"), "private, no-store");
    const body = await ok.text();
    assert.deepEqual(
      JSON.parse(body),
      JSON.parse(JSON.stringify(await jobs.collectionReceipt(desk, job.id))),
    );
    assert.ok(body.includes(job.jobNumber));
    for (const secret of [job.accessToken, job.id, acknowledgement])
      assert.ok(!body.includes(secret));

    assert.equal((await read(job.id)).status, 401);
    // A technician holds services.work only; another branch never sees the job.
    assert.equal((await read(job.id, benchToken)).status, 403);
    assert.equal((await read(job.id, otherToken)).status, 404);
    assert.equal((await read(randomUUID(), deskToken)).status, 404);
    assert.equal((await read("not-a-job", deskToken)).status, 400);
  } finally {
    await app.close();
  }
});

import "reflect-metadata";
import assert from "node:assert/strict";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { OfflineNoticeView } from "../../packages/contracts";
import type { BuyerSettings } from "../../packages/contracts/account";
import { makeApp } from "../../apps/api/src/application";
import { tokenHash } from "../../apps/api/src/auth/password";
import { CommerceService } from "../../apps/api/src/commerce/commerce.service";
import {
  signTestCallback,
  type TestCallback,
} from "../../apps/api/src/commerce/rules";
import { Db } from "../../apps/api/src/db";
import { postMovement } from "../../apps/api/src/inventory/ledger";
import { JobService } from "../../apps/api/src/operations/jobs";
import { processOfflineNotice } from "../../apps/api/src/operations/notice-delivery";
import { seedOfflineNoticeTemplates } from "../../apps/api/src/operations/notice-templates";
import { RelationshipService } from "../../apps/api/src/operations/relationships";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { readWorkerQueue } from "../../apps/worker/src/queue";

const db = new Db(),
  crm = new RelationshipService(db),
  jobs = new JobService(db),
  sales = new CommerceService(db);
const key = randomUUID(),
  proof = "Synthetic private preference evidence";
const permissions = [
  "customers.manage",
  "services.manage",
  "services.work",
  "communications.manage",
  "orders.manage",
  "payments.refund",
];
let app: Awaited<ReturnType<typeof makeApp>>,
  base: string,
  branchId: string,
  otherBranch: string;
let manager: { id: string; branchId: string; permissions: string[] };
let reviewer: typeof manager;
let lead: string,
  other: string,
  denied: string,
  variantId: string,
  serviceTypeId: string;

before(async () => {
  assertTestEnvironment(process.env);
  const org = await db.organisation.create({
    data: { code: `notice-${key}`, name: "Synthetic notices" },
  });
  const branches = await Promise.all(
    ["a", "b"].map((s) =>
      db.branch.create({
        data: {
          organisationId: org.id,
          code: `notice-${s}-${key}`,
          name: `Notice fixture ${s}`,
        },
      }),
    ),
  );
  [branchId, otherBranch] = [branches[0]!.id, branches[1]!.id];
  const role = await db.role.create({
    data: {
      code: `notice-${key}`,
      permissions: {
        create: permissions.map((code) => ({
          permission: {
            connectOrCreate: { where: { code }, create: { code } },
          },
        })),
      },
    },
  });
  const user = async (label: string, branchId: string, authorized: boolean) => {
    const token = randomBytes(32).toString("base64url");
    const row = await db.user.create({
      data: {
        name: label,
        email: `notice-${label}-${key}@example.invalid`,
        branchId,
        passwordHash: "unusable",
        roles: authorized ? { create: { roleId: role.id } } : undefined,
        sessions: {
          create: {
            tokenHash: tokenHash(token),
            expiresAt: new Date(Date.now() + 300_000),
          },
        },
      },
    });
    return { token, id: row.id };
  };
  const staff = await user("lead", branchId, true);
  manager = { id: staff.id, branchId, permissions };
  reviewer = { ...manager, id: (await user("reviewer", branchId, true)).id };
  lead = staff.token;
  other = (await user("other", otherBranch, true)).token;
  denied = (await user("denied", branchId, false)).token;
  const location = await db.location.create({
    data: { name: "Notice test store", code: `notice-${key}`, branchId },
  });
  process.env.PILOT_LOCATION_CODE = location.code;
  process.env.COMMERCE_TEST_CALLBACK_SECRET = randomBytes(32).toString("hex");
  process.env.COMMERCE_TEST_DELIVERY_FEE_KES = "5.00";
  const variant = await db.productVariant.create({
    data: {
      sku: `NOTICE-${key}`,
      price: "20.00",
      product: {
        create: {
          name: "Synthetic notice item",
          slug: `notice-${key}`,
          description: "Synthetic fixture",
          published: true,
          category: {
            create: { name: "Synthetic notice type", slug: `notice-${key}` },
          },
        },
      },
    },
  });
  variantId = variant.id;
  await db.$transaction((tx) =>
    postMovement(tx, {
      type: "OPENING",
      variantId,
      locationId: location.id,
      referenceId: randomUUID(),
      quantityDelta: 1,
      reason: "Synthetic notice fixture",
    }),
  );
  serviceTypeId = (
    await jobs.newType(manager, {
      name: `Notice fixture ${key}`,
      kind: "SERVICE",
    })
  ).id;
  await seedOfflineNoticeTemplates(db);
  app = await makeApp();
  await app.listen(0, "127.0.0.1");
  base = `${await app.getUrl()}/api/v1`;
});
after(async () => {
  try {
    if (app) await app.close();
    if (serviceTypeId)
      await db.serviceType.update({
        where: { id: serviceTypeId },
        data: { active: false },
      });
    if (branchId)
      await db.branch.updateMany({
        where: { id: { in: [branchId, otherBranch] } },
        data: { active: false },
      });
  } finally {
    await db.$disconnect();
  }
});

function contact() {
  return crm.customer(manager, {
    name: "Synthetic notice customer",
    phone: `+999${randomInt(100000000, 999999999)}`,
  });
}
async function consent(
  customerId: string,
  granted: boolean,
  channel = "SMS",
  purpose = "TRANSACTIONAL",
) {
  const r = await fetch(`${base}/admin/customers/${customerId}/consents`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${lead}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ channel, purpose, granted, evidence: proof }),
  });
  assert.equal(r.status, 201);
}
const view = (token: string, query = "") =>
  fetch(`${base}/admin/notifications${query}`, {
    headers: { authorization: `Bearer ${token}` },
  });
async function register(customerId: string) {
  return db.notification.findMany({
    where: { customerId },
    include: { template: true, sourceEvent: true, receipt: true },
  });
}
const requestFor = (id: string) =>
  db.outboxEvent.findFirstOrThrow({
    where: { aggregateId: id, type: "NotificationRequested" },
  });
const deliveryState = (id: string) =>
  db.notification.findUniqueOrThrow({
    where: { id },
    include: { receipt: true },
  });
type DeliveryState = Awaited<ReturnType<typeof deliveryState>>;

test("account corrections and explicit pilot choices are self-only, sequenced with staff consent and never enqueue a message", async () => {
  const c = await contact();
  const another = await contact();
  const session = async (customerId: string) => {
    const token = randomBytes(32).toString("base64url");
    await db.customerSession.create({
      data: {
        customerId,
        tokenHash: tokenHash(token),
        expiresAt: new Date(Date.now() + 300000),
      },
    });
    return token;
  };
  const token = await session(c.id);
  const second = await session(another.id);
  const url = `${base}/store/account/settings`;
  const request = (who: string, body?: unknown, key: string = randomUUID()) =>
    fetch(url, {
      method: body ? "PATCH" : "GET",
      headers: {
        authorization: `Bearer ${who}`,
        "content-type": "application/json",
        "Idempotency-Key": key,
      },
      body: JSON.stringify(body),
    });
  const settings = async (who = token): Promise<BuyerSettings> => {
    const response = await request(who);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    return response.json();
  };
  assert.equal((await request(lead)).status, 401);
  await consent(c.id, true, "SMS", "TRANSACTIONAL");
  const initial = await settings();
  assert.deepEqual(initial.marketing, {
    SMS: null,
    WHATSAPP: null,
    EMAIL: null,
  });
  assert.ok(!JSON.stringify(initial).includes(proof));
  const change = { version: initial.version, name: "  Synthetic corrected  " };
  for (const extra of [
    { phone: another.phone },
    { email: "mail@example.invalid" },
    { customerId: another.id },
    { channel: "SMS", granted: true },
    { name: "  " },
    { name: "a".repeat(121) },
  ])
    assert.equal((await request(token, { ...change, ...extra })).status, 400);
  assert.equal((await request(second, change)).status, 409);
  const key = randomUUID();
  const results = await Promise.all([
    request(token, change, key),
    request(token, change, key),
  ]);
  assert.deepEqual(
    results.map((r) => r.status),
    [200, 200],
  );
  const updated = await settings();
  assert.equal(updated.name, "Synthetic corrected");
  assert.equal(updated.phone, c.phone);
  assert.deepEqual(updated.marketing, initial.marketing);
  assert.equal((await settings(second)).name, another.name);
  const audit = await db.auditEvent.findMany({
    where: { entityId: c.id, action: "customer.name-corrected" },
  });
  assert.equal(audit.length, 1);
  assert.equal(audit[0]?.actorId, null);
  assert.deepEqual(audit[0]?.details, { buyerId: c.id });
  const grant = { version: updated.version, channel: "SMS", granted: true };
  for (const extra of [
    { granted: "false" },
    { granted: null },
    { channel: "PHOTO" },
    { purpose: "TRANSACTIONAL" },
    { actorId: manager.id },
  ])
    assert.equal((await request(token, { ...grant, ...extra })).status, 400);
  const choice = randomUUID();
  assert.equal((await request(token, grant, choice)).status, 200);
  const opted = await settings();
  assert.deepEqual(opted.marketing, { SMS: true, WHATSAPP: null, EMAIL: null });
  await consent(c.id, false, "SMS", "MARKETING");
  assert.equal(
    (await request(token, { ...grant, version: opted.version })).status,
    409,
  );
  assert.equal((await request(token, grant, choice)).status, 200);
  const latest = await settings();
  assert.equal(latest.marketing.SMS, false);
  const withdrawal = {
    version: latest.version,
    channel: "WHATSAPP",
    granted: false,
  };
  const parallel = await Promise.all([
    request(token, withdrawal),
    request(token, withdrawal),
  ]);
  assert.deepEqual(parallel.map((r) => r.status).sort(), [200, 409]);
  assert.deepEqual((await settings()).marketing, {
    SMS: false,
    WHATSAPP: false,
    EMAIL: null,
  });
  const rows = await db.customerConsent.findMany({
    where: { customerId: c.id },
    orderBy: { sequence: "asc" },
  });
  assert.deepEqual(
    rows.map((r) => [
      r.channel,
      r.purpose,
      r.granted,
      r.actorId,
      r.buyerActorId,
    ]),
    [
      ["SMS", "TRANSACTIONAL", true, manager.id, null],
      ["SMS", "MARKETING", true, null, c.id],
      ["SMS", "MARKETING", false, manager.id, null],
      ["WHATSAPP", "MARKETING", false, null, c.id],
    ],
  );
  for (const invalid of [
    { buyerActorId: another.id },
    { buyerActorId: c.id, actorId: manager.id },
    { buyerActorId: c.id, purpose: "TRANSACTIONAL" as const },
    {},
  ])
    await assert.rejects(
      db.customerConsent.create({
        data: {
          customerId: c.id,
          channel: "SMS",
          granted: true,
          evidence: proof,
          purpose: "MARKETING",
          ...invalid,
        },
      }),
      /consent_actor/,
    );
  assert.deepEqual(await register(c.id), []);
  await db.customerSession.deleteMany({ where: { customerId: c.id } });
  assert.equal((await request(token, grant, choice)).status, 401);
  assert.equal((await request(token)).status, 401);
  const snapshot = process.env.CATALOGUE_SNAPSHOT_DATE;
  try {
    process.env.CATALOGUE_SNAPSHOT_DATE = "2026-11-18";
    assert.equal((await request(second)).status, 404);
    assert.equal((await request(second, change)).status, 404);
  } finally {
    if (snapshot === undefined) delete process.env.CATALOGUE_SNAPSHOT_DATE;
    else process.env.CATALOGUE_SNAPSHOT_DATE = snapshot;
  }
});

test("checkout, verified payment failure/retry and delivery transitions produce one offline receipt per notice even on replay", async () => {
  const c = await contact();
  await consent(c.id, true);
  const cart = await sales.createCart({});
  await sales.setItem(cart.id, cart.cartToken, { variantId, quantity: 1 });
  const checkout = {
    cartId: cart.id,
    reviewKey: (await sales.cart(cart.id, cart.cartToken)).review.DELIVERY!.key,
    customer: { name: c.name, phone: c.phone },
    fulfilment: { method: "DELIVERY", address: "Synthetic fixture lane" },
    paymentMethod: "TEST",
  };
  const key = randomUUID();
  const order = await sales.checkout(cart.cartToken, key, checkout);
  assert.equal(
    (await sales.checkout(cart.cartToken, key, checkout)).orderNumber,
    order.orderNumber,
  );
  for (const status of ["FAILED", "SUCCEEDED"] as const) {
    const intent = await sales.initiate(order.lookupToken, randomUUID(), {
      orderNumber: order.orderNumber,
    });
    const attempt = await db.paymentAttempt.findUniqueOrThrow({
      where: { id: intent.attemptId },
    });
    const evidence: TestCallback = {
      eventId: randomUUID(),
      orderNumber: order.orderNumber,
      paymentId: intent.paymentId,
      attemptId: attempt.id,
      providerReference: attempt.providerReference,
      status,
      amount: intent.amount,
      currency: intent.currency,
    };
    const signature = signTestCallback(
      evidence,
      process.env.COMMERCE_TEST_CALLBACK_SECRET!,
    );
    await sales.callback("test", signature, evidence);
    await sales.callback("test", signature, evidence);
  }
  const placed = await db.order.findUniqueOrThrow({
    where: { orderNumber: order.orderNumber },
  });
  for (const status of [
    "PROCESSING",
    "READY_FOR_DISPATCH",
    "SHIPPED",
    "COMPLETED",
  ])
    await sales.advance(manager, placed.id, randomUUID(), { status });
  const notices = await register(c.id);
  assert.deepEqual(
    notices.map((n) => n.template.code).sort(),
    [
      "ORDER_CREATED",
      "PAYMENT_FAILED",
      "PAYMENT_CONFIRMED",
      "ORDER_CONFIRMED",
      "ORDER_PROCESSING",
      "ORDER_READY_FOR_DISPATCH",
      "ORDER_SHIPPED",
      "ORDER_COMPLETED",
    ].sort(),
  );
  for (const n of notices) {
    assert.ok(n.sourceEvent);
    assert.equal(n.status, "QUEUED");
    assert.equal(n.receipt, null);
    const req = await requestFor(n.id);
    assert.deepEqual(req.payload, {
      deliveryMode: "OFFLINE",
      notificationId: n.id,
    });
    const claims = await Promise.all([
      processOfflineNotice(db, req.id),
      processOfflineNotice(db, req.id),
    ]);
    assert.equal(claims.filter(Boolean).length, 1);
    await db.outboxEvent.update({
      where: { id: req.id },
      data: { processedAt: null },
    });
    await processOfflineNotice(db, req.id);
    const saved = await deliveryState(n.id);
    assert.equal(saved.status, "RECORDED_OFFLINE");
    assert.equal(saved.attempts, 1);
    assert.equal(saved.receipt?.notificationId, n.id);
  }

  const payment = await db.payment.findFirstOrThrow({
    where: { orderId: placed.id, status: "SUCCEEDED" },
  });
  const refunds = async () =>
    (await register(c.id)).filter((n) => n.template.code === "ORDER_REFUNDED");
  const request = (amount: string) =>
    sales.requestRefund(manager, payment.id, randomUUID(), {
      amount,
      reason: "Synthetic return",
    });
  const denied = await request("5.00");
  await sales.decideRefund(reviewer, denied.id, randomUUID(), {
    decision: "REJECTED",
    reason: "Synthetic review",
  });
  assert.equal((await refunds()).length, 0);
  for (const [amount, refunded, expectedStatus] of [
    ["5.00", "5.00", "COMPLETED"],
    ["20.00", "25.00", "REFUNDED"],
  ] as const) {
    const r = await request(amount);
    const decisionKey = randomUUID(),
      decision = {
        decision: "APPROVED",
        reason: "Original synthetic tender verified",
      };
    await assert.rejects(
      sales.decideRefund(manager, r.id, randomUUID(), decision),
      /independent/i,
    );
    await sales.decideRefund(reviewer, r.id, decisionKey, decision);
    await sales.decideRefund(reviewer, r.id, decisionKey, decision);
    const queued = (await refunds()).filter(
      (n) => n.sourceEvent?.aggregateId === r.id,
    );
    assert.equal(
      queued.length,
      1,
      "Each approved refund, not an order state change, queues one notice",
    );
    assert.equal(queued[0]!.sourceEvent?.type, "RefundRecorded");
    const req = await requestFor(queued[0]!.id);
    await processOfflineNotice(db, req.id);
    assert.equal(await processOfflineNotice(db, req.id), false);
    const tracked = await sales.lookup(order.orderNumber, order.lookupToken);
    assert.deepEqual(
      [tracked.status, tracked.refunded, tracked.balance],
      [expectedStatus, refunded, "0.00"],
    );
  }
  assert.equal((await refunds()).length, 2);
});

test("job milestones honor channel and purpose, preserve distinct quote revisions and suppress queued notices after withdrawal", async () => {
  const c = await contact();
  await consent(c.id, true, "SMS", "MARKETING");
  await consent(c.id, true, "EMAIL");
  const intake = {
    customerId: c.id,
    serviceTypeId,
    itemDescription: "Synthetic item",
    conditionOnIntake: "Synthetic condition",
    accessories: [],
    instructions: "Synthetic work",
    collectorName: "Synthetic collector",
  };
  const job = await jobs.intake(manager, intake);
  assert.deepEqual(await register(c.id), []);
  await consent(c.id, true);
  await jobs.change(manager, job.id, { status: "ASSESSMENT" });
  const quote = {
    scope: "Synthetic review",
    currency: "KES",
    lines: [
      { description: "Synthetic service", quantity: 1, unitPrice: "5.00" },
    ],
  };
  const command = randomUUID();
  await jobs.quote(manager, job.id, quote, command);
  await jobs.quote(manager, job.id, quote, command);
  const revised = await jobs.quote(
    manager,
    job.id,
    { ...quote, scope: "Revised review" },
    randomUUID(),
  );
  await jobs.approve(job.id, job.accessToken, {
    quoteId: revised.id,
    decision: "APPROVED",
  });
  await jobs.assign(manager, job.id, { userId: manager.id });
  await jobs.change(manager, job.id, { status: "IN_PROGRESS" });
  await jobs.change(manager, job.id, { status: "QUALITY_CHECK" });
  await jobs.quality(manager, job.id, {
    passed: true,
    notes: "Synthetic check",
  });
  const notices = await register(c.id);
  assert.deepEqual(
    notices.map((n) => n.template.code).sort(),
    [
      "SERVICE_QUOTE_READY",
      "SERVICE_QUOTE_READY",
      "SERVICE_APPROVED",
      "SERVICE_IN_PROGRESS",
      "SERVICE_READY",
    ].sort(),
  );
  const ready = notices.find((n) => n.template.code === "SERVICE_READY")!;
  await processOfflineNotice(db, (await requestFor(ready.id)).id);
  await consent(c.id, false);
  await consent(c.id, true);
  for (const n of notices.filter((n) => n.id !== ready.id))
    await processOfflineNotice(db, (await requestFor(n.id)).id);
  const results = await register(c.id);
  assert.equal(results.filter((n) => n.receipt).length, 1);
  assert.ok(
    results
      .filter((n) => !n.receipt)
      .every(
        (n) =>
          n.status === "SUPPRESSED" &&
          n.attempts === 0 &&
          n.reasonCode === "CONSENT_WITHDRAWN",
      ),
  );
  await jobs.settlement(manager, job.id, {
    currency: "KES",
    amount: "5.00",
    reference: "offline-settlement",
  });
  await jobs.handover(manager, job.id, {
    receiptToken: job.accessToken,
    collectorName: intake.collectorName,
    acknowledgement: "Synthetic acceptance",
    verificationMethod: "IN_PERSON",
  });
  const completed = (await register(c.id)).find(
    (n) => n.template.code === "SERVICE_COMPLETED",
  )!;
  await processOfflineNotice(db, (await requestFor(completed.id)).id);
  assert.ok(
    await db.offlineNoticeReceipt.findUnique({
      where: { notificationId: completed.id },
    }),
  );
});

test("failed offline receipt rolls back, backs off and stops; only authorized staff in its branch can see the failure", async () => {
  const c = await contact();
  await db.customerBranch.create({
    data: { customerId: c.id, branchId: otherBranch },
  });
  await consent(c.id, true);
  const template = await db.notificationTemplate.findUniqueOrThrow({
    where: { code: "ORDER_CREATED" },
  });
  const baseline = await readWorkerQueue(db);
  const notice = await crm.notify(manager, {
    customerId: c.id,
    templateId: template.id,
    reference: "private-manual-reference",
  });
  assert.ok(notice);
  const req = await requestFor(notice.id);
  const second = await crm.notify(manager, {
    customerId: c.id,
    templateId: template.id,
    reference: randomUUID(),
  });
  assert.ok(second);
  const otherRequest = await requestFor(second.id);
  await db.outboxEvent.update({
    where: { id: otherRequest.id },
    data: { processedAt: new Date() },
  });
  const legacy = await db.notification.create({
    data: {
      customerId: c.id,
      templateId: template.id,
      reference: randomUUID(),
      status: "SIMULATED",
    },
  });
  await db.outboxEvent.createMany({
    data: [
      { type: "NotificationRequested", aggregateId: legacy.id, payload: {} },
      { type: "OrderCreated", aggregateId: second.id, payload: {} },
    ],
  });
  const pending = await readWorkerQueue(db);
  assert.equal(pending.noticePending, baseline.noticePending + 1);
  assert.equal(pending.noticeDue, baseline.noticeDue + 1);
  assert.notEqual(
    (await deliveryState(notice.id)).reference,
    "private-manual-reference",
  );
  for (let i = 1; i <= 3; i++) {
    await processOfflineNotice(db, req.id, async (tx, notificationId) => {
      await tx.offlineNoticeReceipt.create({ data: { notificationId } });
      await tx.$queryRaw`SELECT 1/0`; // A real failed PostgreSQL statement, not an outbound provider.
    });
    const saved: DeliveryState = await deliveryState(notice.id);
    assert.equal(saved.attempts, i);
    assert.equal(saved.receipt, null);
    assert.equal(saved.status, i === 3 ? "FAILED" : "RETRY");
    assert.equal(await processOfflineNotice(db, req.id), false);
    if (i < 3) {
      assert.ok(saved.nextAttemptAt && saved.nextAttemptAt > new Date());
      await db.notification.update({
        where: { id: saved.id },
        data: { nextAttemptAt: new Date(Date.now() + 86_400_000) },
      });
      const delayed = await readWorkerQueue(db);
      assert.equal(delayed.noticePending, pending.noticePending);
      assert.equal(delayed.noticeDue, baseline.noticeDue);
      assert.equal(delayed.noticeRetry, baseline.noticeRetry + 1);
      await db.notification.update({
        where: { id: saved.id },
        data: { nextAttemptAt: new Date(0) },
      });
      const due = await readWorkerQueue(db);
      assert.equal(due.noticeDue, pending.noticeDue);
      assert.ok(due.noticeOldestOverdueMs >= Date.now() - 60_000);
    } else assert.equal(saved.nextAttemptAt, null);
  }
  assert.ok((await requestFor(notice.id)).processedAt);
  const terminal = await readWorkerQueue(db);
  assert.equal(terminal.noticePending, baseline.noticePending);
  assert.equal(terminal.noticeDue, baseline.noticeDue);
  assert.equal(terminal.noticeRetry, baseline.noticeRetry);
  assert.equal(terminal.noticeFailed, baseline.noticeFailed + 1);
  await db.outboxEvent.update({
    where: { id: otherRequest.id },
    data: { processedAt: null },
  });
  await processOfflineNotice(db, otherRequest.id, async (tx) => {
    await tx.$queryRaw`SELECT 1/0`;
  });
  assert.equal(
    (await readWorkerQueue(db)).noticeRetry,
    baseline.noticeRetry + 1,
  );
  await db.notification.update({
    where: { id: second.id },
    data: { nextAttemptAt: new Date(0) },
  });
  await processOfflineNotice(db, otherRequest.id);
  assert.equal((await deliveryState(second.id)).status, "RECORDED_OFFLINE");
  const recovered = await readWorkerQueue(db);
  assert.equal(recovered.noticePending, baseline.noticePending);
  assert.equal(recovered.noticeRetry, baseline.noticeRetry);
  assert.equal(recovered.noticeFailed, terminal.noticeFailed);
  await db.outboxEvent.update({
    where: { id: req.id },
    data: { processedAt: null },
  });
  await processOfflineNotice(db, req.id);
  const failed = await view(lead, "?status=FAILED");
  assert.equal(failed.status, 200);
  const { items } = (await failed.json()) as { items: OfflineNoticeView[] };
  assert.equal(items.length, 1);
  assert.equal(items[0]!.id, notice.id);
  assert.equal(items[0]!.reasonCode, "OFFLINE_RECEIPT_FAILED");
  assert.equal(items[0]!.attempts, 3);
  for (const privateText of [
    c.phone,
    c.id,
    c.name,
    proof,
    "private-manual-reference",
    "division by zero",
  ])
    assert.ok(!JSON.stringify(items).includes(privateText));
  assert.deepEqual(await (await view(other)).json(), { items: [] });
  assert.equal((await view(denied)).status, 403);
  assert.equal((await view(lead, `?branchId=${otherBranch}`)).status, 400);
});

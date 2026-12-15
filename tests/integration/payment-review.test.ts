import { strict as assert } from "node:assert";
import { randomBytes, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import type { INestApplication } from "@nestjs/common";
import { makeApp } from "../../apps/api/src/application";
import { hashPassword } from "../../apps/api/src/auth/password";
import { CommerceService } from "../../apps/api/src/commerce/commerce.service";
import { PaymentReviewService } from "../../apps/api/src/commerce/payment-review";
import {
  capabilityHash,
  signTestCallback,
} from "../../apps/api/src/commerce/rules";
import { reference } from "../../apps/api/src/commerce/shared";
import { Db } from "../../apps/api/src/db";
import { assertTestEnvironment } from "../../scripts/test-environment";

const path = "admin/reports/payments";
const currency = "KES";
const amount = "81.25";
let app: INestApplication,
  db: Db,
  base: string,
  manager: string,
  outside: string;
let branchId: string, locationId: string, userId: string;
function request(route: string, token?: string, data?: unknown) {
  return fetch(`${base}/${route}`, {
    method: data ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
  });
}
async function login(email: string) {
  const r = await request("auth/login", undefined, {
    email,
    password: process.env.SEED_PASSWORD,
  });
  assert.equal(r.status, 200);
  return (await r.json()).token as string;
}
const lookup = (reference: string, actor = manager) =>
  request(`${path}/lookup`, actor, { reference });
const close = (date: string, actor = manager) =>
  request(`${path}?date=${date}`, actor);

before(async () => {
  assertTestEnvironment(process.env);
  app = await makeApp();
  await app.listen(0, "127.0.0.1");
  base = `${await app.getUrl()}/api/v1`;
  db = app.get(Db);
  const code = randomUUID(),
    email = `${code}@example.test`;
  const branch = await db.branch.create({
    data: {
      name: "Synthetic closing",
      code,
      organisation: { create: { code, name: "Closing test" } },
      locations: { create: { name: "Till", code } },
      users: {
        create: {
          email,
          name: "Closing manager",
          passwordHash: await hashPassword(process.env.SEED_PASSWORD!),
          roles: { create: { role: { connect: { code: "manager" } } } },
        },
      },
    },
    include: { locations: true, users: true },
  });
  branchId = branch.id;
  locationId = branch.locations[0].id;
  userId = branch.users[0].id;
  manager = await login(email);
  outside = await login("manager@example.test");
});
after(async () => {
  if (app) await app.close();
});

test("review requires both permissions and a bounded Nairobi date; no branch override", async () => {
  const sales = await login("sales@example.test");
  assert.equal((await request(path)).status, 401);
  assert.equal((await close("2026-01-01", sales)).status, 403);
  assert.equal((await lookup(randomUUID(), sales)).status, 403);
  assert.equal((await close("2026-02-30")).status, 400);
  assert.equal((await close(`2026-01-01&branchId=${branchId}`)).status, 400);
  assert.equal((await lookup("x".repeat(81))).status, 400);
  const service = app.get(PaymentReviewService);
  const actor = { id: userId, branchId, permissions: ["reports.read"] };
  await assert.rejects(service.report(actor, { date: "2026-01-01" }), {
    status: 403,
  });
  await assert.rejects(service.lookup(actor, { reference: randomUUID() }), {
    status: 403,
  });
});

test("exact lookup and unsettled review use actual attempt states, never private fields or rejected evidence", async () => {
  const commerce = app.get(CommerceService);
  const orderNumber = reference("HI");
  const token = randomBytes(32).toString("base64url");
  const order = await db.order.create({
    data: {
      orderNumber,
      branchId,
      locationId,
      currency,
      subtotal: amount,
      total: amount,
      channel: "ONLINE",
      status: "PENDING_PAYMENT",
      contactName: "Private fixture",
      contactPhone: "+254700000000",
      lookupTokenHash: capabilityHash(token),
      expiresAt: new Date(Date.now() + 600000),
    },
  });
  const start = () => commerce.initiate(token, randomUUID(), { orderNumber });
  const intent = await start();
  const { providerReference } = await db.paymentAttempt.findUniqueOrThrow({
    where: { id: intent.attemptId },
  });
  const result = await lookup(providerReference);
  assert.equal(result.status, 200);
  assert.match(result.headers.get("cache-control")!, /no-store/);
  const pending = await result.json();
  assert.equal(pending.paymentId, intent.paymentId);
  assert.equal(pending.order.id, order.id);
  assert.equal(pending.attempts[0].status, "PENDING");
  assert.equal(pending.attempts[0].resolvedAt, null);
  assert.equal((await lookup(providerReference.slice(0, -1))).status, 404);
  assert.equal((await lookup(providerReference, outside)).status, 404);
  assert.equal((await lookup(intent.paymentId, outside)).status, 404);

  const event = {
    eventId: randomUUID(),
    orderNumber,
    paymentId: intent.paymentId,
    attemptId: intent.attemptId,
    amount,
    currency,
    providerReference,
    status: "FAILED" as const,
  };
  const signature = signTestCallback(
    event,
    process.env.COMMERCE_TEST_CALLBACK_SECRET!,
  );
  await assert.rejects(commerce.callback("test", "bad", event), {
    status: 403,
  });
  await assert.rejects(commerce.callback("unsupported", signature, event), {
    status: 404,
  });
  assert.equal(
    (await (await lookup(intent.paymentId)).json()).status,
    "PENDING",
  );
  const send = () => commerce.callback("test", signature, event);
  await Promise.all([send(), send()]);
  assert.equal(
    await db.paymentCallbackEvent.count({
      where: { attemptId: intent.attemptId },
    }),
    1,
  );
  const failed = await (await lookup(providerReference)).json();
  assert.equal(failed.status, "FAILED");
  assert.equal(failed.attempts[0].status, "FAILED");
  assert.ok(failed.attempts[0].resolvedAt);
  const retry = await start();
  const report = await (await close("2026-01-01")).json();
  assert.equal(report.unsettled[0].attempts[0].id, retry.attemptId);
  assert.equal(
    (await (await lookup(intent.paymentId)).json()).attempts.length,
    2,
  );
  assert.equal(
    (await (await lookup(providerReference)).json()).attempts.length,
    1,
  );
  const other = await (await close("2026-01-01", outside)).json();
  assert.ok(!JSON.stringify(other).includes(intent.paymentId));
  const output = JSON.stringify({ report, failed, pending });
  for (const value of [
    token,
    signature,
    event.eventId,
    "Private fixture",
    order.contactPhone!,
    "lookupToken",
    "digest",
    "reason",
    "actorId",
  ]) {
    assert.ok(!output.includes(value));
  }
  await db.order.update({
    where: { id: order.id },
    data: { expiresAt: new Date(Date.now() - 1000) },
  });
  const late = {
    ...event,
    eventId: randomUUID(),
    attemptId: retry.attemptId,
    status: "SUCCEEDED" as const,
    providerReference: report.unsettled[0].attempts[0].providerReference,
  };
  await assert.rejects(
    commerce.callback(
      "test",
      signTestCallback(late, process.env.COMMERCE_TEST_CALLBACK_SECRET!),
      late,
    ),
    { status: 409 },
  );
  const cancelled = await (await lookup(late.providerReference)).json();
  assert.equal(cancelled.attempts[0].status, "CANCELLED");
  assert.equal(cancelled.order.deadlinePassed, true);
  assert.equal(cancelled.captured, "0.00");
  assert.equal(
    await db.paymentCallbackEvent.count({
      where: { attemptId: retry.attemptId },
    }),
    0,
  );
});

test("closing separates split cash, test settlement and approval dates at Nairobi midnight", async () => {
  const before = new Date("2026-04-09T20:59:59.999Z");
  const at = new Date("2026-04-09T21:00:00.000Z");
  const after = new Date("2026-04-10T21:00:00.000Z");
  const sale = (currency: string, total: string) =>
    db.order.create({
      data: {
        branchId,
        locationId,
        orderNumber: reference("HI"),
        currency,
        channel: "POS",
        status: "COMPLETED",
        paymentStatus: "SUCCEEDED",
        subtotal: total,
        total,
        paid: total,
        createdAt: before,
      },
    });
  const order = await sale(currency, "80.25");
  const cash = await db.payment.create({
    data: {
      orderId: order.id,
      method: "CASH",
      amount: "50.25",
      captured: "50.25",
      currency,
      status: "PARTIALLY_REFUNDED",
      refunded: "15.10",
      createdAt: at,
      refunds: {
        create: (
          [
            { amount: "10.10", status: "APPROVED", decidedAt: at },
            { amount: "5.00", status: "APPROVED", decidedAt: after },
            { amount: "6.00", status: "REJECTED", decidedAt: at },
            { amount: "7.00", status: "REQUESTED", decidedAt: null },
          ] as const
        ).map((r) => ({
          ...r,
          currency,
          createdAt: at,
          requestedBy: userId,
          reason: "Private fixture",
        })),
      },
    },
  });
  await db.payment.createMany({
    data: [
      {
        orderId: order.id,
        method: "CASH",
        amount: "30.00",
        captured: "30.00",
        currency,
        status: "SUCCEEDED",
        createdAt: at,
      },
      {
        orderId: (await sale("USD", "1.00")).id,
        method: "CASH",
        amount: "1.00",
        captured: "1.00",
        currency: "USD",
        status: "SUCCEEDED",
        createdAt: at,
      },
    ],
  });
  await db.payment.create({
    data: {
      orderId: (await sale(currency, amount)).id,
      method: "TEST",
      amount,
      captured: amount,
      currency,
      status: "SUCCEEDED",
      createdAt: before,
      attempts: {
        create: [
          {
            provider: "test",
            providerReference: reference("test"),
            createdAt: before,
            resolvedAt: before,
            status: "FAILED",
          },
          {
            provider: "test",
            providerReference: reference("test"),
            createdAt: before,
            resolvedAt: at,
            status: "SUCCEEDED",
          },
        ],
      },
    },
  });
  const result = await (await close("2026-04-10")).json();
  assert.deepEqual(result.rows, [
    {
      currency,
      method: "CASH",
      payments: 2,
      refunds: 1,
      captured: "80.25",
      refunded: "10.10",
      net: "70.15",
    },
    {
      currency,
      method: "TEST",
      payments: 1,
      refunds: 0,
      captured: amount,
      refunded: "0.00",
      net: amount,
    },
    {
      currency: "USD",
      method: "CASH",
      payments: 1,
      refunds: 0,
      captured: "1.00",
      refunded: "0.00",
      net: "1.00",
    },
  ]);
  assert.deepEqual((await (await close("2026-04-09")).json()).rows, []);
  assert.deepEqual((await (await close("2026-04-11")).json()).rows, [
    {
      currency,
      method: "CASH",
      payments: 0,
      refunds: 1,
      captured: "0.00",
      refunded: "5.00",
      net: "-5.00",
    },
  ]);
  assert.deepEqual(
    (await (await close("2026-04-10", outside)).json()).rows,
    [],
  );
  const tender = await (await lookup(cash.id)).json();
  assert.deepEqual(tender.attempts, []);
  assert.equal(tender.refunded, "15.10");
  assert.ok(!JSON.stringify(tender).includes("Private fixture"));
});

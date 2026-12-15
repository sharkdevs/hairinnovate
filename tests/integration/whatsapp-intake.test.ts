import assert from "node:assert/strict";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { makeApp } from "../../apps/api/src/application";
import { tokenHash } from "../../apps/api/src/auth/password";
import { Db } from "../../apps/api/src/db";
import { assertTestEnvironment } from "../../scripts/test-environment";

let app: Awaited<ReturnType<typeof makeApp>>, db: Db, url: string;
let lead: Operator, colleague: Operator, other: Operator, sales: Operator;
type Operator = { id: string; branchId: string; token: string };
const event = () => ({
  eventId: randomUUID(),
  phone: `+2547${randomInt(10000000, 99999999)}`,
  text: "Is the sample wig available?",
});

before(async () => {
  assertTestEnvironment(process.env);
  app = await makeApp();
  await app.listen(0, "127.0.0.1");
  db = app.get(Db);
  url = `${await app.getUrl()}/api/v1/admin/whatsapp-simulations`;
  const org = await db.organisation.create({
    data: {
      name: "Synthetic inbox",
      code: randomUUID(),
      branches: {
        create: ["A", "B"].map((name) => ({ name, code: randomUUID() })),
      },
    },
    include: { branches: true },
  });
  async function operator(branchId: string, role = "support") {
    const token = randomBytes(32).toString("base64url");
    const { id } = await db.user.create({
      data: {
        name: "Test operator",
        email: `${randomUUID()}@example.invalid`,
        passwordHash: "unusable",
        branchId,
        roles: { create: { role: { connect: { code: role } } } },
        sessions: {
          create: {
            tokenHash: tokenHash(token),
            expiresAt: new Date(Date.now() + 600_000),
          },
        },
      },
    });
    return { id, branchId, token };
  }
  const [a, b] = org.branches;
  lead = await operator(a.id);
  colleague = await operator(a.id);
  other = await operator(b.id);
  sales = await operator(a.id, "sales");
});
after(async () => {
  if (lead && other)
    await db.branch.updateMany({
      where: { id: { in: [lead.branchId, other.branchId] } },
      data: { active: false },
    });
  await app?.close();
});

function receive(body: unknown, staff?: Operator) {
  return fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(staff && { Authorization: `Bearer ${staff.token}` }),
    },
    body: JSON.stringify(body),
  });
}

test("W-07 rejects anonymous, wrong-role, non-test and malformed intake before claiming an event", async () => {
  const input = event();
  assert.equal((await receive(input)).status, 401);
  assert.equal((await receive(input, sales)).status, 403);
  const availability = () =>
    fetch(url, { headers: { Authorization: `Bearer ${lead.token}` } });
  try {
    process.env.APP_ENV = "local";
    assert.deepEqual(await (await availability()).json(), { enabled: true });
    for (const mode of ["staging", "production", ""]) {
      process.env.APP_ENV = mode;
      assert.deepEqual(await (await availability()).json(), { enabled: false });
      assert.equal((await receive(input, lead)).status, 404);
    }
  } finally {
    process.env.APP_ENV = "test";
  }
  for (const change of [
    { eventId: undefined },
    { eventId: "unbounded-key" },
    { phone: "071" },
    { text: " " },
    { text: "x".repeat(1001) },
    { text: "invalid\0text" },
    { branchId: other.branchId },
    { granted: true },
    { payload: {} },
  ]) {
    assert.equal((await receive({ ...input, ...change }, lead)).status, 400);
  }
  assert.equal(
    await db.idempotencyKey.count({ where: { key: input.eventId } }),
    0,
  );
  assert.equal(await db.customer.count({ where: { phone: input.phone } }), 0);
});

test("concurrent deliveries, a later replay and another event reuse one canonical WhatsApp thread", async () => {
  const input = event();
  const retry = {
    ...input,
    eventId: input.eventId.toUpperCase(),
    phone: `0${input.phone.slice(4)}`,
  };
  const [a, b] = await Promise.all([
    receive(input, lead),
    receive(retry, colleague),
  ]);
  assert.equal(a.status, 201);
  assert.equal(b.status, 201);
  const receipt = await a.json();
  assert.deepEqual(await b.json(), receipt);
  const { conversationId, messageId } = receipt;
  assert.deepEqual(receipt, { conversationId, messageId });
  const next = await receive(
    { ...input, eventId: randomUUID(), text: "Which length?" },
    lead,
  );
  assert.equal((await next.json()).conversationId, conversationId);
  assert.deepEqual(await (await receive(input, colleague)).json(), receipt);
  assert.equal((await receive(input, other)).status, 409);
  assert.equal(
    (await receive({ ...input, text: "Different" }, lead)).status,
    409,
  );
  const changed = event();
  assert.equal(
    (await receive({ ...input, phone: changed.phone }, lead)).status,
    409,
  );
  assert.equal(await db.customer.count({ where: { phone: changed.phone } }), 0);
  const thread = await db.conversation.findUniqueOrThrow({
    where: { id: conversationId },
    include: {
      messages: true,
      customer: {
        include: { branches: true, consents: true, notifications: true },
      },
    },
  });
  assert.equal(thread.channel, "WHATSAPP_MANUAL");
  assert.equal(thread.branchId, lead.branchId);
  assert.equal(thread.customer.phone, input.phone);
  assert.deepEqual(
    thread.customer.branches.map((b) => b.branchId),
    [lead.branchId],
  );
  assert.deepEqual(thread.customer.consents, []);
  assert.deepEqual(thread.customer.notifications, []);
  assert.equal(thread.messages.length, 2);
  const saved = thread.messages.find((m) => m.id === messageId)!;
  assert.equal(saved.kind, "SIMULATED_WHATSAPP_INBOUND");
  assert.equal(saved.text, input.text);
  assert.ok([lead.id, colleague.id].includes(saved.actorId));
  const audit = await db.auditEvent.findMany({
    where: { entityId: messageId },
    select: { actorId: true, details: true },
  });
  assert.deepEqual(audit, [{ actorId: saved.actorId, details: null }]);
  const claim = await db.idempotencyKey.findFirstOrThrow({
    where: { key: input.eventId },
  });
  const result = claim.response;
  assert.ok(result && typeof result === "object" && !Array.isArray(result));
  assert.match(String(result.digest), /^[0-9a-f]{64}$/);
  assert.deepEqual(result, { digest: result.digest, recordId: messageId });
});

test("racing conflicting submissions for the same event commit only the winning text", async () => {
  const input = event();
  const texts = [input.text, "Another enquiry"];
  const responses = await Promise.all(
    texts.map((text) => receive({ ...input, text }, lead)),
  );
  assert.deepEqual(responses.map((r) => r.status).sort(), [201, 409]);
  const messages = await db.conversationMessage.findMany({
    where: { conversation: { customer: { phone: input.phone } } },
    select: { text: true },
  });
  assert.deepEqual(messages, [
    { text: texts[responses.findIndex((r) => r.ok)] },
  ]);
});

test("an unverified customer rolls back the claim; retry after a branch link keeps the existing name and notes", async () => {
  const input = event();
  const customer = await db.customer.create({
    data: {
      name: "Existing synthetic buyer",
      phone: input.phone,
      branches: { create: { branchId: other.branchId } },
    },
  });
  assert.equal((await receive(input, lead)).status, 409);
  assert.equal(
    await db.idempotencyKey.count({ where: { key: input.eventId } }),
    0,
  );
  assert.equal(
    await db.customerBranch.count({ where: { customerId: customer.id } }),
    1,
  );
  await db.customerBranch.create({
    data: { customerId: customer.id, branchId: lead.branchId },
  });
  const thread = await db.conversation.create({
    data: {
      customerId: customer.id,
      branchId: lead.branchId,
      messages: { create: { text: "Internal note", actorId: lead.id } },
      assignments: { create: { userId: colleague.id, actorId: lead.id } },
    },
  });
  const result = await receive(input, lead);
  assert.equal(result.status, 201);
  assert.equal((await result.json()).conversationId, thread.id);
  const updated = await db.conversation.findUniqueOrThrow({
    where: { id: thread.id },
    include: { messages: true, assignments: true, customer: true },
  });
  assert.equal(updated.customer.name, customer.name);
  assert.deepEqual(
    updated.assignments.map((a) => a.userId),
    [colleague.id],
  );
  assert.deepEqual(updated.messages.map((m) => m.kind).sort(), [
    "MANUAL_NOTE",
    "SIMULATED_WHATSAPP_INBOUND",
  ]);
});

import "reflect-metadata";
import assert from "node:assert/strict";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { Db } from "../../apps/api/src/db";
import { tokenHash } from "../../apps/api/src/auth/password";
import { JobService } from "../../apps/api/src/operations/jobs";
import { RelationshipService } from "../../apps/api/src/operations/relationships";
import { postMovement } from "../../apps/api/src/inventory/ledger";
import {
  matchContact,
  type Staff,
} from "../../apps/api/src/operations/db-helpers";

const db = new Db(),
  jobs = new JobService(db),
  crm = new RelationshipService(db);
const key = randomUUID(),
  customerPhone = () => `+999${randomInt(100000000, 999999999)}`;
let manager: Staff, technician: Staff, outsider: Staff;
let serviceTypeId: string, variantId: string, locationId: string;
const baseIntake = {
  itemDescription: "Synthetic unit",
  conditionOnIntake: "Synthetic frayed edge",
  instructions: "Repair the edge",
  accessories: ["Synthetic carrying bag"],
  collectorName: "Test collector",
};
const exampleQuote = {
  scope: "Replace the synthetic edge only",
  currency: "KES",
  deposit: "5.00",
  lines: [{ description: "Test labour", quantity: 2, unitPrice: "60.20" }],
};

before(async () => {
  assertTestEnvironment(process.env);
  const org = await db.organisation.create({
    data: { code: `op-${key}`, name: "Synthetic operations lab" },
  });
  const [a, b] = await Promise.all(
    ["A", "B"].map((code) =>
      db.branch.create({
        data: {
          code: `op-${code}-${key}`,
          name: `Synthetic ${code}`,
          organisationId: org.id,
        },
      }),
    ),
  );
  const p = await db.permission.upsert({
    where: { code: "services.work" },
    update: {},
    create: { code: "services.work" },
  });
  const role = await db.role.create({
    data: {
      code: `test-tech-${key}`,
      permissions: { create: { permissionId: p.id } },
    },
  });
  const user = async (label: string, branchId: string, tech = false) => {
    const u = await db.user.create({
      data: {
        email: `${label}-${key}@example.invalid`,
        name: `Synthetic ${label}`,
        passwordHash: "unusable",
        branchId,
        ...(tech ? { roles: { create: { roleId: role.id } } } : {}),
      },
    });
    return {
      id: u.id,
      branchId,
      permissions: tech
        ? ["services.work"]
        : [
            "services.manage",
            "communications.manage",
            "customers.manage",
            "trade.manage",
          ],
    };
  };
  [manager, technician, outsider] = await Promise.all([
    user("manager", a.id),
    user("tech", a.id, true),
    user("other", b.id, true),
  ]);
  locationId = (
    await db.location.create({
      data: { code: `op-${key}`, name: "Synthetic stockroom", branchId: a.id },
    })
  ).id;
  const svc = await jobs.newType(manager, {
    name: `Synthetic service ${key}`,
    kind: "CUSTOM",
    currency: "KES",
  });
  serviceTypeId = svc.id;
  const product = await db.product.create({
    data: {
      name: "Synthetic material",
      slug: `test-op-${key}`,
      description: "Synthetic fixture",
      category: {
        create: { slug: `test-op-${key}`, name: "Synthetic materials" },
      },
    },
  });
  variantId = (
    await db.productVariant.create({
      data: {
        productId: product.id,
        sku: `OP-${key}`,
        price: "99.99",
        currency: "KES",
      },
    })
  ).id;
  await db.$transaction((tx) =>
    postMovement(tx, {
      variantId,
      locationId,
      quantityDelta: 3,
      type: "OPENING",
      reason: "Synthetic material fixture",
      referenceId: randomUUID(),
    }),
  );
});
after(async () => {
  try {
    if (manager && outsider)
      await db.branch.updateMany({
        where: { id: { in: [manager.branchId!, outsider.branchId!] } },
        data: { active: false },
      });
    if (serviceTypeId)
      await db.serviceType.update({
        where: { id: serviceTypeId },
        data: { active: false },
      });
  } finally {
    await db.$disconnect();
  }
});

async function newJob() {
  const phone = customerPhone();
  const request = await jobs.request({
    name: "Synthetic requester",
    phone,
    description: "Synthetic specification",
    serviceTypeId,
    branchId: manager.branchId,
    specification: { style: "Bob", color: "Brown" },
  });
  const job = await jobs.intake(manager, {
    ...baseIntake,
    requestId: request.id,
    verifiedPhone: phone,
  });
  return { request, job, phone };
}

test("phone deduplication never grants branch profile access without verified linking", async () => {
  const other = { ...manager, id: outsider.id, branchId: outsider.branchId };
  const phone = customerPhone(),
    c = await crm.customer(manager, {
      name: "Protected identity",
      phone,
      email: "private@example.invalid",
    });
  await crm.address(manager, c.id, {
    label: "Home",
    address: "Synthetic confidential location",
  });
  const submitted = { name: "Unverified caller", phone };
  const guest = await db.$transaction((tx) =>
    matchContact(tx, other.branchId!, submitted, "GUEST"),
  );
  assert.deepEqual(guest, { id: c.id });
  await assert.rejects(crm.customer(other, submitted));
  await assert.rejects(
    crm.openThread(other, { ...submitted, channel: "PHONE_MANUAL" }),
  );
  await assert.rejects(crm.profile(other, c.id));
  const r = await jobs.request({
    ...submitted,
    serviceTypeId,
    description: "Synthetic request",
    branchId: other.branchId,
    specification: { style: "Bob" },
  });
  await assert.rejects(async () =>
    jobs.intake(other, { ...baseIntake, requestId: r.id }),
  );
  await assert.rejects(
    jobs.intake(other, {
      ...baseIntake,
      requestId: r.id,
      verifiedPhone: customerPhone(),
    }),
  );
  assert.equal(
    (await db.serviceRequest.findUniqueOrThrow({ where: { id: r.id } })).status,
    "REQUESTED",
  );
  assert.equal(
    await db.customerBranch.count({
      where: { customerId: c.id, branchId: other.branchId! },
    }),
    0,
  );
  const job = await jobs.intake(other, {
    ...baseIntake,
    requestId: r.id,
    verifiedPhone: phone,
  });
  assert.equal(job.customerId, c.id);
  assert.equal((await crm.profile(other, c.id)).name, "Protected identity");
  const c2 = await crm.customer(manager, {
    name: "Separate contact",
    phone: customerPhone(),
  });
  await crm.linkContact(other, {
    name: c2.name,
    phone: c2.phone,
    verificationMethod: "IN_PERSON",
    evidence: "Synthetic approval",
  });
  assert.equal((await crm.profile(other, c2.id)).id, c2.id);
});

test("job custody, private revision approval, deposit, stock, QC and verified settlement are atomic", async () => {
  const { request, job, phone } = await newJob();
  const { id, accessToken } = job;
  await assert.rejects(
    jobs.intake(manager, {
      ...baseIntake,
      requestId: request.id,
      verifiedPhone: phone,
    }),
    /unavailable/,
  );
  await assert.rejects(
    jobs.privateJob(id, randomBytes(32).toString("base64url")),
    /not found/i,
  );
  await assert.rejects(jobs.detail(outsider, id), /not found/i);
  await assert.rejects(jobs.detail(technician, id, true), /not found/i);
  const privateCard = await jobs.privateJob(id, accessToken);
  for (const field of [
    "collectorName",
    "customerId",
    "tokenHash",
    "instructions",
    "custody",
    "settlements",
    "history",
  ])
    assert.ok(!(field in privateCard));
  await assert.rejects(jobs.quote(manager, id, exampleQuote), /Assessment/);
  await jobs.change(manager, id, { status: "ASSESSMENT" });
  const command = randomUUID();
  const first = await jobs.quote(manager, id, exampleQuote, command);
  assert.equal(first.total.toFixed(2), "120.40");
  await assert.rejects(
    jobs.approve(id, randomBytes(32).toString("base64url"), {
      quoteId: first.id,
      decision: "APPROVED",
    }),
  );
  await jobs.approve(id, accessToken, {
    quoteId: first.id,
    decision: "APPROVED",
  });
  assert.equal(
    (await jobs.quote(manager, id, exampleQuote, command)).id,
    first.id,
  );
  assert.equal((await jobs.privateJob(id, accessToken)).status, "APPROVED");
  await assert.rejects(
    jobs.quote(
      manager,
      id,
      { ...exampleQuote, scope: "Changed scope" },
      command,
    ),
    /Idempotency/,
  );
  await assert.rejects(jobs.assign(manager, id, { userId: outsider.id }));
  await jobs.assign(manager, id, { userId: technician.id });
  const options = await jobs.materialOptions(technician, id, {});
  const option = options.items.find(
    (row) => row.locationId === locationId && row.variantId === variantId,
  );
  assert.ok(option);
  assert.deepEqual(Object.keys(option).sort(), [
    "locationId",
    "name",
    "sku",
    "variantId",
  ]);
  await assert.rejects(jobs.materialOptions(outsider, id, {}), /not found/i);
  const technicianView = async (value: unknown) => {
    assert.deepEqual(value, await jobs.detail(technician, id, true));
    assert.doesNotMatch(
      JSON.stringify(value),
      /"(?:customerId|collectorName|tokenHash|approvedTotal|quotedTotal|amountPaid|currency|deposit|unitPrice|total|settlements|actorId)"/,
    );
  };
  await technicianView(
    (await jobs.list(technician, {}, true)).items.find((j) => j.id === id),
  );
  await jobs.transfer(manager, id, {
    from: manager.id,
    to: technician.id,
    reason: "Released to assigned technician",
  });
  await assert.rejects(
    jobs.transfer(manager, id, {
      from: manager.id,
      to: technician.id,
      reason: "Stale handoff",
    }),
  );
  await assert.rejects(
    jobs.change(technician, id, { status: "IN_PROGRESS" }, true),
    /deposit/,
  );
  const pay = {
    amount: "5.00",
    currency: "KES",
    reference: "synthetic-deposit",
  };
  const [one, two] = await Promise.all([
    jobs.settlement(manager, id, pay),
    jobs.settlement(manager, id, pay),
  ]);
  assert.equal(one.id, two.id);
  await assert.rejects(
    jobs.settlement(manager, id, { ...pay, amount: "6.00" }),
    /reference/,
  );
  await technicianView(
    await jobs.change(technician, id, { status: "IN_PROGRESS" }, true),
  );
  const revised = await jobs.quote(manager, id, {
    ...exampleQuote,
    scope: "Repair and add synthetic trim",
    specification: { style: "Braided" },
    lines: [
      { description: "Changed labour", quantity: 1, unitPrice: "130.45" },
    ],
  });
  assert.equal(revised.revision, 2);
  await assert.rejects(
    jobs.approve(id, accessToken, { quoteId: first.id, decision: "APPROVED" }),
    /not current/,
  );
  const material = {
    variantId,
    locationId,
    quantity: 2,
    reference: "synthetic-material",
  };
  await assert.rejects(
    jobs.material(technician, id, material, true),
    /approved work/,
  );
  assert.equal(
    (await db.jobQuote.findUniqueOrThrow({ where: { id: first.id } })).scope,
    exampleQuote.scope,
  );
  await jobs.approve(id, accessToken, {
    quoteId: revised.id,
    decision: "APPROVED",
  });
  await jobs.change(technician, id, { status: "IN_PROGRESS" }, true);
  const m = await jobs.material(technician, id, material, true);
  await technicianView(m);
  await technicianView(await jobs.material(technician, id, material, true));
  await assert.rejects(
    jobs.material(technician, id, { ...material, reference: "overdraw" }, true),
    /stock/,
  );
  assert.equal(await db.materialConsumption.count({ where: { jobId: id } }), 1);
  assert.equal(
    await db.inventoryMovement.count({
      where: {
        type: "MATERIAL",
        referenceId: (
          await db.materialConsumption.findUniqueOrThrow({
            where: {
              jobId_reference: { jobId: id, reference: material.reference },
            },
          })
        ).id,
      },
    }),
    1,
  );
  await jobs.change(technician, id, { status: "QUALITY_CHECK" }, true);
  const qcResult = await jobs.quality(
    technician,
    id,
    { passed: false, notes: "Fixture needs rework" },
    true,
  );
  await technicianView(qcResult);
  assert.equal(qcResult.status, "IN_PROGRESS");
  await jobs.change(technician, id, { status: "QUALITY_CHECK" }, true);
  assert.equal(
    (
      await jobs.quality(
        technician,
        id,
        { passed: true, notes: "Fixture inspected" },
        true,
      )
    ).status,
    "READY_FOR_COLLECTION",
  );
  const release = {
    collectorName: baseIntake.collectorName,
    verificationMethod: "IN_PERSON",
    acknowledgement: "Synthetic signed receipt",
    receiptToken: accessToken,
  };
  await assert.rejects(jobs.handover(manager, id, release), /settlement/);
  await jobs.settlement(manager, id, {
    amount: "125.45",
    currency: "KES",
    reference: "synthetic-final",
  });
  await assert.rejects(
    jobs.handover(manager, id, { ...release, collectorName: "Unknown" }),
    /Collector/,
  );
  await assert.rejects(
    jobs.handover(manager, id, {
      ...release,
      receiptToken: randomBytes(32).toString("base64url"),
    }),
    /not found/i,
  );
  const releases = await Promise.allSettled([
    jobs.handover(manager, id, release),
    jobs.handover(manager, id, release),
  ]);
  assert.equal(releases.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await jobs.privateJob(id, accessToken)).status, "COMPLETED");
  assert.equal(await db.jobCustodyEvent.count({ where: { jobId: id } }), 3);
  assert.equal(await db.jobHandover.count({ where: { jobId: id } }), 1);
  assert.equal(
    await db.outboxEvent.count({
      where: { type: "ServiceJobCompleted", aggregateId: id },
    }),
    1,
  );
});

test("declining a quote requires reassessment and cancelling still records the physical return", async () => {
  const { job } = await newJob();
  await jobs.change(manager, job.id, { status: "ASSESSMENT" });
  const quote = await jobs.quote(manager, job.id, exampleQuote);
  await jobs.approve(job.id, job.accessToken, {
    quoteId: quote.id,
    decision: "DECLINED",
  });
  await assert.rejects(
    jobs.change(manager, job.id, { status: "ON_HOLD" }),
    /Reason/,
  );
  await jobs.change(manager, job.id, {
    status: "ON_HOLD",
    reason: "Awaiting collection decision",
  });
  await assert.rejects(
    jobs.change(manager, job.id, { status: "APPROVED" }),
    /Invalid status/,
  );
  await jobs.change(manager, job.id, {
    status: "CANCELLED",
    reason: "Customer declined repair",
  });
  const item = await jobs.handover(manager, job.id, {
    collectorName: baseIntake.collectorName,
    verificationMethod: "IN_PERSON",
    acknowledgement: "Collected unrepaired",
    receiptToken: job.accessToken,
  });
  assert.equal(item.status, "CANCELLED");
  assert.equal(
    await db.jobCustodyEvent.count({
      where: { jobId: job.id, to: "CUSTOMER" },
    }),
    1,
  );
});

test("one identity across channels, scoped order links, consent withdrawal and notification replay", async () => {
  const local = `07${randomInt(10000000, 99999999)}`,
    phone = `+254${local.slice(1)}`;
  const [c, thread] = await Promise.all([
    crm.customer(manager, { name: "Synthetic inbox contact", phone: local }),
    crm.openThread(manager, {
      name: "Synthetic inbox contact",
      phone,
      channel: "WHATSAPP_MANUAL",
    }),
  ]);
  assert.equal(c.id, thread.customerId);
  const matched = await crm.customer(manager, {
    name: "Unverified replacement name",
    phone,
  });
  assert.equal(matched.name, "Synthetic inbox contact");
  assert.ok(!("passwordHash" in matched));
  assert.equal(await db.customer.count({ where: { phone } }), 1);
  await assert.rejects(crm.profile(outsider, c.id));
  await assert.rejects(
    crm.message(outsider, thread.id, { text: "Other branch note" }),
  );
  assert.equal(
    (
      await crm.message(manager, thread.id, {
        text: "Synthetic inbound enquiry summary",
      })
    ).kind,
    "MANUAL_NOTE",
  );
  const order = await db.order.create({
    data: {
      branchId: manager.branchId!,
      locationId,
      customerId: c.id,
      channel: "POS",
      status: "CONFIRMED",
      orderNumber: `TEST-${randomBytes(8).toString("hex")}`,
      currency: "KES",
      subtotal: "0",
      total: "0",
    },
  });
  const touch = await crm.link(manager, thread.id, { orderId: order.id });
  assert.equal(touch.source, "whatsapp");
  const inboxContact = { name: "Synthetic inbox contact", phone: local };
  assert.throws(
    () => crm.openThread(manager, inboxContact),
    /Invalid request fields/,
  );
  assert.throws(
    () => crm.openThread(manager, { ...inboxContact, channel: "UNKNOWN" }),
    /Invalid request fields/,
  );
  const instagram = await crm.openThread(manager, {
    ...inboxContact,
    channel: "INSTAGRAM_MANUAL",
  });
  assert.notEqual(instagram.id, thread.id);
  assert.equal(instagram.customerId, thread.customerId);
  assert.equal(
    (await crm.link(manager, instagram.id, { orderId: order.id })).source,
    "instagram",
  );
  assert.equal(await db.customer.count({ where: { phone } }), 1);
  assert.equal(
    (await crm.link(manager, thread.id, { orderId: order.id })).id,
    touch.id,
  );
  const other = await crm.openThread(manager, {
    name: "Another synthetic contact",
    phone: customerPhone(),
    channel: "X_MANUAL",
  });
  await assert.rejects(
    crm.link(manager, other.id, { orderId: order.id }),
    /not found/i,
  );
  const template = await crm.template(manager, {
    code: `TEST_${randomBytes(8).toString("hex").toUpperCase()}`,
    channel: "WHATSAPP",
    purpose: "TRANSACTIONAL",
  });
  const notice = {
    customerId: c.id,
    templateId: template.id,
    reference: "synthetic-notice",
  };
  await assert.rejects(crm.notify(manager, notice), /consent/);
  await crm.consent(manager, c.id, {
    channel: "WHATSAPP",
    purpose: "MARKETING",
    granted: true,
    evidence: "Synthetic opt-in record",
  });
  await assert.rejects(crm.notify(manager, notice), /consent/);
  const pref = {
    channel: "WHATSAPP",
    purpose: "TRANSACTIONAL",
    evidence: "Synthetic individual preference",
  };
  await crm.consent(manager, c.id, { ...pref, granted: true });
  const [first, again] = await Promise.all([
    crm.notify(manager, notice),
    crm.notify(manager, notice),
  ]);
  assert.equal(first?.status, "QUEUED");
  assert.equal(first?.id, again?.id);
  await crm.consent(manager, c.id, { ...pref, granted: false });
  await assert.rejects(
    crm.notify(manager, { ...notice, reference: "withdrawn" }),
    /consent/,
  );
  assert.equal(
    await db.notification.count({
      where: { customerId: c.id, templateId: template.id },
    }),
    1,
  );
});

test("HTTP guards separate public requests, private receipt access, technician work and management actions", async () => {
  const { makeApp } = await import("../../apps/api/src/application");
  const { job } = await newJob();
  const cap = await db.permission.upsert({
    where: { code: "services.manage" },
    update: {},
    create: { code: "services.manage" },
  });
  const role = await db.role.create({
    data: {
      code: `op-manager-${key}`,
      permissions: { create: { permissionId: cap.id } },
      users: { create: { userId: manager.id } },
    },
  });
  assert.ok(role.id);
  const token = async (userId: string) => {
    const raw = randomBytes(32).toString("base64url");
    await db.staffSession.create({
      data: {
        userId,
        tokenHash: tokenHash(raw),
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });
    return raw;
  };
  const [tech, lead] = await Promise.all([
    token(technician.id),
    token(manager.id),
  ]);
  const app = await makeApp();
  try {
    await app.listen(0, "127.0.0.1");
    const base = `${await app.getUrl()}/api/v1`;
    const get = (route: string, bearer?: string) =>
      fetch(base + route, {
        headers: bearer ? { Authorization: `Bearer ${bearer}` } : {},
      });
    assert.equal((await get("/service-types")).status, 200);
    assert.equal((await get(`/admin/service-jobs/${job.id}`)).status, 401);
    assert.equal(
      (await get(`/admin/service-jobs/${job.id}`, tech)).status,
      403,
    );
    assert.equal(
      (await get(`/admin/service-jobs/${job.id}`, lead)).status,
      200,
    );
    assert.equal((await get(`/service-jobs/${job.id}`, lead)).status, 404);
    const privateJob = await fetch(`${base}/service-jobs/${job.id}`, {
      headers: { "X-Service-Token": job.accessToken },
    });
    assert.equal(privateJob.status, 200);
    assert.ok(!(await privateJob.text()).includes(job.accessToken));
    assert.equal((await get(`/admin/work/jobs/${job.id}`, tech)).status, 404);
    await jobs.assign(manager, job.id, { userId: technician.id });
    assert.equal((await get(`/admin/work/jobs/${job.id}`, tech)).status, 200);
    const noCredit = await get("/admin/trade/credit-policy", lead);
    assert.equal(noCredit.status, 403);
    const forbidden = await fetch(
      `${base}/admin/service-jobs/${job.id}/settlements`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${tech}`,
        },
        body: JSON.stringify({
          amount: "5.00",
          currency: "KES",
          reference: "unauthorized",
        }),
      },
    );
    assert.equal(forbidden.status, 403);
    assert.equal(await db.jobSettlement.count({ where: { jobId: job.id } }), 0);
    const photos = await fetch(`${base}/service-requests`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Synthetic request",
        phone: customerPhone(),
        branchId: manager.branchId,
        serviceTypeId,
        description: "Synthetic intake",
        specification: { style: "Bob" },
        photo: "unapproved-image",
      }),
    });
    assert.equal(photos.status, 400);
  } finally {
    await app.close();
  }
});
test("trade pricing requires an approved same-branch account, minimum, active SKU and buyer session", async () => {
  const c = await crm.customer(manager, {
    name: "Synthetic trade contact",
    phone: customerPhone(),
  });
  const p = await crm.createBaseList(manager, {
    name: `Trade-${key}`,
    currency: "KES",
    items: [{ variantId, price: "62.30", minimumQuantity: 5 }],
  });
  const list = await crm.list(manager, { priceListId: p.id, minimumUnits: 3 });
  assert.ok(
    !(await crm.baseLists(outsider, {})).items.some((l) => l.id === p.id),
  );
  await assert.rejects(
    crm.list(outsider, { priceListId: p.id, minimumUnits: 1 }),
    /not found/i,
  );
  const a = await crm.account(manager, {
    customerId: c.id,
    priceListId: list.id,
    businessName: "Synthetic salon",
  });
  await assert.rejects(crm.price(manager, c.id, variantId, "5"), /No approved/);
  await assert.rejects(
    crm.setAccount(outsider, a.id, { status: "APPROVED" }),
    /not found/i,
  );
  await crm.setAccount(manager, a.id, { status: "APPROVED" });
  await assert.rejects(crm.price(manager, c.id, variantId, "4"), /minimum/);
  const token = randomBytes(32).toString("base64url");
  await assert.rejects(
    crm.buyerPrice(token, manager.branchId!, variantId, "5"),
    /Unauthorized/,
  );
  await db.customerSession.create({
    data: {
      customerId: c.id,
      tokenHash: tokenHash(token),
      expiresAt: new Date(Date.now() + 3_600_000),
    },
  });
  assert.equal(
    (
      await crm.buyerPrice(token, manager.branchId!, variantId, "5")
    ).unitPrice.toFixed(2),
    "62.30",
  );
  await assert.rejects(
    crm.buyerPrice(token, outsider.branchId!, variantId, "5"),
    /No approved/,
  );
  await crm.setAccount(manager, a.id, { status: "SUSPENDED" });
  await assert.rejects(
    crm.buyerPrice(token, manager.branchId!, variantId, "5"),
    /No approved/,
  );
  assert.equal(crm.credit().enabled, false);
  assert.equal(
    await db.creditAccount.count({ where: { tradeAccountId: a.id } }),
    0,
  );
});

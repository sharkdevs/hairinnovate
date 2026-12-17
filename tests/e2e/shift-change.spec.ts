import { randomBytes, randomInt } from "node:crypto";
import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../../apps/api/src/auth/password";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { takeStaffLoginSlot } from "./staff-login-window";

const erp = process.env.ERP_URL ?? "http://127.0.0.1:3101";
const api = process.env.API_BASE_URL ?? "http://127.0.0.1:4100/api/v1";

async function signIn(page: Page, email: string, password: string) {
  await page.goto(`${erp}/login`);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await takeStaffLoginSlot();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
}

// Fixture only: the seeded administrator brings a job to collection through the API.
async function asAdmin(request: APIRequestContext) {
  await takeStaffLoginSlot();
  const login = await request.post(`${api}/auth/login`, {
    data: {
      email: "admin@example.test",
      password: process.env.SEED_PASSWORD,
    },
  });
  expect(login.status()).toBe(200);
  const { token } = await login.json();
  return async (path: string, method = "POST", data?: object) => {
    const r = await request.fetch(`${api}/${path}`, {
      method,
      data,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(r.ok(), `${method} ${path}: ${r.status()}`).toBeTruthy();
    return r.json();
  };
}

const disclosure = (page: Page, summary: string) =>
  page.locator("details").filter({
    has: page.locator("summary", { hasText: summary }),
  });

async function open(page: Page, summary: string) {
  const box = disclosure(page, summary);
  await box.locator("summary").first().click();
  return box.locator("form");
}

test("forms the previous shift left open send nothing after the next colleague signs in at the same desk", async ({
  page,
  request,
}) => {
  test.setTimeout(300000);
  assertTestEnvironment(process.env);
  expect(
    process.env.SEED_PASSWORD,
    "Supply the disposable fixture password",
  ).toBeTruthy();
  const tag = `sw${randomInt(100000, 999999)}`;
  const secret = randomBytes(24).toString("base64url");
  const collector = `Synthetic shift customer ${tag}`;
  const db = new PrismaClient();
  try {
    const admin = await db.user.findUniqueOrThrow({
      where: { email: "admin@example.test" },
      select: { id: true, branchId: true },
    });
    const location = await db.location.findFirstOrThrow({
      where: { code: "NBO-SHOP", branchId: admin.branchId },
      select: { id: true },
    });
    const variant = await db.productVariant.findFirstOrThrow({
      where: { sku: "SYN-WIG-01" },
      select: { id: true },
    });
    const supplier = await db.supplier.create({
      data: {
        name: `Synthetic shift supplier ${tag}`,
        branchId: admin.branchId,
        actorId: admin.id,
      },
      select: { id: true, name: true },
    });
    // Two ordinary colleagues who both receive stock and run the service desk; neither is elevated.
    const colleague = async (shift: string) =>
      db.user.create({
        data: {
          name: `Synthetic ${shift} shift ${tag}`,
          email: `${shift}-shift-${tag}@example.test`,
          branchId: admin.branchId,
          passwordHash: await hashPassword(secret),
          roles: {
            create: ["procurement", "reception"].map((code) => ({
              role: { connect: { code } },
            })),
          },
        },
        select: { id: true, email: true },
      });
    const early = await colleague("early");
    const late = await colleague("late");

    // A walk-in job, priced, approved, worked and passed, so both settlement and handover are offered.
    const call = await asAdmin(request);
    const customer = await call("admin/customers", "POST", {
      name: collector,
      phone: `+2547${randomInt(10000000, 99999999)}`,
    });
    const { items: types } = await call("service-types", "GET");
    const type = types.find(
      (t: { name: string }) => t.name === "Demo service assessment",
    );
    const job = await call("admin/service-jobs", "POST", {
      customerId: customer.id,
      serviceTypeId: type.id,
      itemDescription: `Synthetic shift piece ${tag}`,
      conditionOnIntake: "Synthetic loose weft",
      accessories: [],
      instructions: "Re-sew the synthetic weft",
      collectorName: collector,
    });
    await call(`admin/service-jobs/${job.id}/status`, "PATCH", {
      status: "ASSESSMENT",
    });
    const quote = await call(`admin/service-jobs/${job.id}/quotes`, "POST", {
      scope: "Re-sew the synthetic weft",
      currency: "KES",
      lines: [
        {
          description: "Synthetic weft repair",
          quantity: 1,
          unitPrice: "80.00",
        },
      ],
    });
    const approval = await request.post(
      `${api}/service-jobs/${job.jobNumber}/approvals`,
      {
        headers: { "X-Service-Token": job.accessToken },
        data: { quoteId: quote.id, decision: "APPROVED" },
      },
    );
    expect(approval.status()).toBe(201);
    const { items: staff } = await call(
      "admin/service-assignees?limit=100",
      "GET",
    );
    const technician = staff.find(
      (s: { name: string }) => s.name === "Demo technician",
    );
    await call(`admin/service-jobs/${job.id}/assignments`, "POST", {
      userId: technician.id,
    });
    for (const status of ["IN_PROGRESS", "QUALITY_CHECK"])
      await call(`admin/service-jobs/${job.id}/status`, "PATCH", { status });
    await call(`admin/service-jobs/${job.id}/quality-checks`, "POST", {
      passed: true,
      notes: "Synthetic weft holds",
    });

    const context = page.context();
    await signIn(page, early.email, secret);
    const stale: [Locator, string][] = [];
    await test.step("the early shift leaves filled-in forms open on four screens", async () => {
      const stock = new URLSearchParams({
        supplier: supplier.name,
        product: "SYN-WIG-01",
        locationId: location.id,
      });
      for (const [screen, path] of [
        [page, "/inventory"],
        [await context.newPage(), "/procurement"],
      ] as const) {
        await screen.goto(`${erp}${path}?${stock}`);
        const receipt = await open(screen, "Record goods receipt");
        await receipt
          .getByLabel("Supplier", { exact: true })
          .selectOption(supplier.id);
        await receipt
          .getByLabel("Receiving location")
          .selectOption(location.id);
        await receipt
          .getByLabel("Variant", { exact: true })
          .selectOption(variant.id);
        await receipt
          .getByLabel("Delivery reference")
          .fill(`SHIFT${path.replace("/", "-")}-${tag}`);
        await receipt.getByLabel("Accepted units").fill("1");
        stale.push([receipt, "Post receipt"]);
      }

      const profile = await context.newPage();
      await profile.goto(`${erp}/customers/${customer.id}`);
      const consent = await open(profile, "Record consent decision");
      await consent.getByLabel("Customer decision").selectOption("GRANTED");
      await consent.getByLabel("Evidence").fill(`Synthetic consent ${tag}`);
      stale.push([consent, "Save decision"]);

      const card = await context.newPage();
      await card.goto(`${erp}/services/jobs/${job.id}`);
      await expect(
        card.getByRole("heading", { name: job.jobNumber }),
      ).toBeVisible();
      const settlement = await open(card, "Record test settlement");
      await settlement.getByLabel("Amount (KES)").fill("80.00");
      await settlement.getByLabel("Payment reference").fill(`SYN-${tag}`);
      await settlement
        .getByLabel("I confirm this simulated offline settlement.")
        .check();
      stale.push([settlement, "Record test settlement"]);
      const handover = await open(card, "Verify and hand over");
      await handover.getByLabel("Verified collector name").fill(collector);
      await handover
        .getByLabel("Customer’s private receipt code")
        .fill(job.accessToken);
      await handover
        .getByLabel("Collector acknowledgement")
        .fill(`Synthetic collection acknowledged ${tag}`);
      await handover.getByLabel("I verified the collector in person.").check();
      stale.push([handover, "Complete handover"]);
    });

    await test.step("at the shift change the early colleague signs out and the late colleague signs in", async () => {
      const desk = await context.newPage();
      await desk.goto(`${erp}/`);
      await desk.getByRole("button", { name: "Sign out" }).click();
      await expect(desk.getByRole("button", { name: "Sign in" })).toBeVisible();
      await signIn(desk, late.email, secret);
    });

    await test.step("each left-open form is refused without recording anything for either colleague", async () => {
      for (const [form, button] of stale) {
        await form.getByRole("button", { name: button }).click();
        await expect(form.getByRole("alert")).toContainText(
          "opened under a different staff sign-in",
        );
      }
      expect(
        await db.goodsReceipt.count({ where: { supplierId: supplier.id } }),
      ).toBe(0);
      expect(
        await db.customerConsent.count({ where: { customerId: customer.id } }),
      ).toBe(0);
      const after = await db.serviceJob.findUniqueOrThrow({
        where: { id: job.id },
        select: {
          status: true,
          amountPaid: true,
          handover: { select: { id: true } },
          _count: { select: { settlements: true } },
        },
      });
      expect(after.status).toBe("READY_FOR_COLLECTION");
      expect(after.amountPaid.toFixed(2)).toBe("0.00");
      expect(after.handover).toBeNull();
      expect(after._count.settlements).toBe(0);
      expect(
        await db.auditEvent.count({
          where: { actorId: { in: [early.id, late.id] } },
        }),
      ).toBe(0);
    });

    await test.step("reopened under the late colleague's own sign-in, the form records their decision", async () => {
      const [consent] = stale[2]!;
      const profile = consent.page();
      await profile.reload();
      const fresh = await open(profile, "Record consent decision");
      await fresh.getByLabel("Customer decision").selectOption("GRANTED");
      await fresh.getByLabel("Evidence").fill(`Synthetic consent ${tag}`);
      await fresh.getByRole("button", { name: "Save decision" }).click();
      await expect
        .poll(() =>
          db.customerConsent.findMany({
            where: { customerId: customer.id },
            select: { actorId: true, granted: true },
          }),
        )
        .toEqual([{ actorId: late.id, granted: true }]);
    });
  } finally {
    await db.$disconnect();
  }
});

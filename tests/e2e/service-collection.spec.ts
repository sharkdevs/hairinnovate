import { randomInt, randomUUID } from "node:crypto";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { takeStaffLoginSlot } from "./staff-login-window";

const erp = process.env.ERP_URL ?? "http://127.0.0.1:3101";
const api = process.env.API_BASE_URL ?? "http://127.0.0.1:4100/api/v1";

async function authorized(request: APIRequestContext, role: string) {
  await takeStaffLoginSlot();
  const login = await request.post(`${api}/auth/login`, {
    data: {
      email: `${role}@example.test`,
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

async function signIn(page: Page, role: string) {
  const password = process.env.SEED_PASSWORD;
  expect(password, "Local SEED_PASSWORD is required").toBeTruthy();
  await page.goto(`${erp}/login`);
  await page.getByLabel("Email address").fill(`${role}@example.test`);
  await page.getByLabel("Password", { exact: true }).fill(password!);
  await takeStaffLoginSlot();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
}

async function fitsViewport(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

const summary = (page: Page, label: string) =>
  page
    .locator("dl > div")
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator("dd");

test("service desk staff print a collection receipt only after full settlement and verified handover", async ({
  page,
  request,
}) => {
  test.setTimeout(300000);
  const tag = `cr${randomInt(100000, 999999)}`;
  const name = `Synthetic collector ${tag}`,
    phone = `+2547${randomInt(10000000, 99999999)}`,
    acknowledgement = `Synthetic collection acknowledged ${tag}`;
  const settlementReferences = [`SYN-${tag}-1`, `SYN-${tag}-2`];

  // Fixture: a walk-in priced with two lines, approved by the customer, worked and passed QC.
  const admin = await authorized(request, "admin");
  const customer = await admin("admin/customers", "POST", { name, phone });
  const { items: types } = await admin("service-types", "GET");
  const type = types.find(
    (t: { name: string }) => t.name === "Demo service assessment",
  );
  const intake = (label: string) =>
    admin("admin/service-jobs", "POST", {
      customerId: customer.id,
      serviceTypeId: type.id,
      itemDescription: `${label} ${tag}`,
      conditionOnIntake: "Synthetic loose weft",
      accessories: [],
      instructions: "Re-sew the synthetic weft",
      collectorName: name,
    });
  const job = await intake("Synthetic collection piece");
  const unassigned = await intake("Synthetic unassigned piece");
  await admin(`admin/service-jobs/${job.id}/status`, "PATCH", {
    status: "ASSESSMENT",
  });
  const quote = await admin(`admin/service-jobs/${job.id}/quotes`, "POST", {
    scope: "Re-sew the synthetic weft and refresh the edge",
    currency: "KES",
    lines: [
      { description: "Synthetic weft repair", quantity: 2, unitPrice: "60.20" },
      { description: "Synthetic edge thread", quantity: 1, unitPrice: "15.35" },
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
  const { items: staff } = await admin(
    "admin/service-assignees?limit=100",
    "GET",
  );
  const technician = staff.find(
    (s: { name: string }) => s.name === "Demo technician",
  );
  await admin(`admin/service-jobs/${job.id}/assignments`, "POST", {
    userId: technician.id,
  });
  for (const status of ["IN_PROGRESS", "QUALITY_CHECK"])
    await admin(`admin/service-jobs/${job.id}/status`, "PATCH", { status });
  await admin(`admin/service-jobs/${job.id}/quality-checks`, "POST", {
    passed: true,
    notes: "Synthetic weft holds",
  });

  await signIn(page, "reception");
  const receiptUrl = `${erp}/services/jobs/${job.id}/receipt`;

  await test.step("before settlement and handover there is no receipt to print", async () => {
    await page.goto(receiptUrl);
    await expect(
      page.getByRole("heading", { name: "No collection receipt yet" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Print receipt" }),
    ).toHaveCount(0);
    await page.getByRole("link", { name: "Back to the job card" }).click();
    await expect(
      page.getByRole("heading", { name: job.jobNumber }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "View collection receipt" }),
    ).toHaveCount(0);
  });

  await test.step("the desk records two test settlements and the verified handover", async () => {
    for (const [amount, reference, paid] of [
      ["100.00", settlementReferences[0]!, "KES 100.00"],
      ["35.75", settlementReferences[1]!, "KES 135.75"],
    ]) {
      if (!(await page.getByLabel("Amount (KES)").isVisible()))
        await page
          .getByText("Record test settlement", { exact: true })
          .first()
          .click();
      await page.getByLabel("Amount (KES)").fill(amount);
      await page.getByLabel("Payment reference").fill(reference);
      await page
        .getByLabel("I confirm this simulated offline settlement.")
        .check();
      await page
        .getByRole("button", { name: "Record test settlement" })
        .click();
      await expect(summary(page, "Recorded payments")).toHaveText(paid);
    }
    // Paid in full but not yet handed over: still no receipt.
    await page.goto(receiptUrl);
    await expect(
      page.getByRole("heading", { name: "No collection receipt yet" }),
    ).toBeVisible();
    await page.goto(`${erp}/services/jobs/${job.id}`);
    await page.getByText("Verify and hand over").click();
    await page.getByLabel("Verified collector name").fill(name);
    await page
      .getByLabel("Customer’s private receipt code")
      .fill(job.accessToken);
    await page.getByLabel("Collector acknowledgement").fill(acknowledgement);
    await page.getByLabel("I verified the collector in person.").check();
    await page.getByRole("button", { name: "Complete handover" }).click();
    await expect(
      page.locator(".pill").filter({ hasText: "Completed" }),
    ).toBeVisible();
  });

  const receipt = page.getByRole("article", { name: "Collection receipt" });
  await test.step("the receipt shows the approved lines, exact totals and the handover, and nothing private", async () => {
    await page.getByRole("link", { name: "View collection receipt" }).click();
    await expect(page).toHaveURL(receiptUrl);
    await expect(receipt.getByRole("heading", { level: 1 })).toHaveText(
      "Collection receipt",
    );
    for (const text of [
      "Hair Innovate · Test service",
      job.jobNumber,
      `Synthetic collection piece ${tag}`,
      "Pilot test record",
      "Approved work · Revision 1",
      "Re-sew the synthetic weft and refresh the edge",
      "Synthetic weft repair",
      "2 × KES 60.20",
      "KES 120.40",
      "Synthetic edge thread",
      "1 × KES 15.35",
      "KES 100.00",
      "KES 35.75",
      name,
    ])
      await expect(receipt).toContainText(text);
    await expect(summary(page, "Approved total")).toHaveText("KES 135.75");
    await expect(
      receipt
        .getByRole("list", { name: "Approved quote lines" })
        .getByRole("listitem"),
    ).toHaveText([/^Synthetic edge thread/, /^Synthetic weft repair/]);
    await expect(summary(page, "Paid")).toHaveText("KES 135.75");
    await expect(summary(page, "Balance")).toHaveText("KES 0.00");
    await expect(summary(page, "Collected by")).toHaveText(name);
    await expect(receipt.locator("header time")).toHaveText(
      /^Collected .+\(Nairobi\)$/,
    );
    await expect(
      receipt.getByRole("region", { name: "Test settlements" }).locator("li"),
    ).toHaveCount(2);
    const main = page.getByRole("main");
    for (const hidden of [
      job.accessToken,
      job.id,
      phone,
      acknowledgement,
      ...settlementReferences,
      "In person",
      "IN_PERSON",
    ])
      await expect(main).not.toContainText(hidden);
    await expect(
      page.getByRole("button", { name: "Print receipt" }),
    ).toBeVisible();
    await fitsViewport(page);
  });

  await test.step("on the narrowest phone the sheet still fits without sideways scrolling", async () => {
    const size = page.viewportSize();
    await page.setViewportSize({ width: 320, height: 640 });
    await summary(page, "Balance").scrollIntoViewIfNeeded();
    await expect(summary(page, "Balance")).toBeInViewport();
    await expect(summary(page, "Balance")).toHaveText("KES 0.00");
    await fitsViewport(page);
    if (size) await page.setViewportSize(size);
  });

  await test.step("printing shows the receipt alone, without the staff shell or controls", async () => {
    await page.emulateMedia({ media: "print" });
    await expect(receipt).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Print receipt" }),
    ).toBeHidden();
    await expect(
      page.getByRole("link", { name: "Back to the job card" }),
    ).toBeHidden();
    for (const text of [job.jobNumber, "KES 135.75", "KES 0.00", name])
      await expect(receipt).toContainText(text, { useInnerText: true });
    await expect(page.locator("body")).toHaveText(await receipt.innerText(), {
      useInnerText: true,
    });
    await page.emulateMedia({ media: "screen" });
  });

  await test.step("an unknown job has no receipt page to disclose", async () => {
    await page.goto(`${erp}/services/jobs/${randomUUID()}/receipt`);
    await expect(
      page.getByRole("heading", { name: "Page not found" }),
    ).toBeVisible();
  });

  await test.step("a technician cannot open the receipt, and another job is simply not found", async () => {
    await signIn(page, "technician");
    await page.goto(receiptUrl);
    await expect(
      page.getByRole("heading", { name: "Access restricted" }),
    ).toBeVisible();
    await expect(page.getByRole("main")).not.toContainText(job.jobNumber);
    await page.goto(`${erp}/work/${unassigned.id}`);
    await expect(
      page.getByRole("heading", { name: "Page not found" }),
    ).toBeVisible();
    await expect(page.locator("body")).not.toContainText(unassigned.jobNumber);
  });
});

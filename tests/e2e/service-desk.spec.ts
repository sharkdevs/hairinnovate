import { test, expect, type Page } from "@playwright/test";
import { randomInt, randomUUID } from "node:crypto";
import { takeStaffLoginSlot } from "./staff-login-window";

const shop = process.env.STOREFRONT_URL ?? "http://127.0.0.1:3100",
  erp = process.env.ERP_URL ?? "http://127.0.0.1:3101",
  api = process.env.API_BASE_URL ?? "http://127.0.0.1:4100/api/v1";
const phone = () => `+2547${randomInt(10000000, 99999999)}`;
const uuid = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;

async function signIn(page: Page, role = "admin") {
  const password = process.env.SEED_PASSWORD;
  expect(password, "Local SEED_PASSWORD is required").toBeTruthy();
  await page.goto(`${erp}/login`);
  await page.getByLabel("Email address").fill(`${role}@example.test`);
  await page.getByLabel("Password", { exact: true }).fill(password!);
  await takeStaffLoginSlot();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
}

// Synthetic customer requests are created through the public API, oldest first.
async function createRequests(
  request: import("@playwright/test").APIRequestContext,
  tag: string,
  count: number,
) {
  const catalogue = await (await request.get(`${api}/service-types`)).json();
  const type = catalogue.items.find(
    (t: { name: string }) => t.name === "Demo service assessment",
  );
  const branch = catalogue.branches.find(
    (b: { name: string }) => b.name === "Demo Nairobi",
  );
  expect(type && branch, "Seeded demo service and branch").toBeTruthy();
  const phones: string[] = [];
  for (let i = 0; i < count; i++) {
    phones.push(phone());
    const response = await request.post(`${api}/service-requests`, {
      headers: { "Idempotency-Key": randomUUID() },
      data: {
        name: `Synthetic ${tag} ${String(i).padStart(2, "0")}`,
        phone: phones[i],
        description: `Synthetic paging ${tag} ${i}`,
        serviceTypeId: type.id,
        branchId: branch.id,
      },
    });
    expect(response.ok()).toBeTruthy();
  }
  return phones;
}

async function findRequests(page: Page, tag: string) {
  await page.goto(`${erp}/services`);
  const queue = page.getByRole("search", { name: "Find service requests" });
  await queue.getByLabel("Reference, name or phone").fill(tag);
  await queue.getByRole("button", { name: "Apply filters" }).click();
}

async function recordIntake(page: Page, label: string, verifiedPhone: string) {
  await page.getByLabel("Item description").fill(label);
  await page
    .getByLabel("Phone number verified with customer in person")
    .fill(verifiedPhone);
  await page.getByLabel("Condition at intake").fill("Synthetic intact item");
  await page.getByLabel("Work instructions").fill("Assess the synthetic piece");
  await page.getByLabel("Expected collector name").fill(label);
  await page
    .getByRole("button", { name: "Create job and issue receipt" })
    .click();
  await expect(page.getByRole("status")).toContainText("Intake recorded");
  await expect(
    page.getByRole("button", { name: "Create job and issue receipt" }),
  ).toHaveCount(0);
  const jobId = await page
    .getByText("Job ID", { exact: true })
    .locator("..")
    .locator("dd")
    .innerText();
  await page.getByText("Reveal private code").click();
  return { jobId, code: await page.locator(".token").innerText() };
}

test("an older service request beyond the first page is found, received and never shown as a raw identifier", async ({
  page,
  request,
}) => {
  test.setTimeout(240000);
  const tag = `pg${randomInt(100000, 999999)}`;
  const phones = await createRequests(request, tag, 22);
  await signIn(page);
  await findRequests(page, tag);
  const rows = page.locator("article").filter({ hasText: `Synthetic ${tag}` });
  await expect(page.getByText("Showing 1–20 of 22")).toBeVisible();
  await expect(rows).toHaveCount(20);
  await page.getByRole("link", { name: "Next requests" }).click();
  await expect(page.getByText("Showing 21–22 of 22")).toBeVisible();
  await expect(rows).toHaveCount(2);
  const oldest = rows.filter({ hasText: `Synthetic ${tag} 00` });
  await oldest.getByRole("link", { name: "Record intake" }).click();
  await expect(page.getByText(`Synthetic ${tag} 00`).first()).toBeVisible();
  await expect(page.getByText(/Request REQ-/)).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText(uuid);
  const intakeUrl = page.url();
  await recordIntake(page, `Synthetic ${tag} 00`, phones[0]);

  await page.goto(intakeUrl);
  await expect(
    page.getByText("This request was already received"),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: /^JOB-/ })).toBeVisible();
  await expect(page.getByText("Reveal private code")).toHaveCount(0);
  await page.goto(`${erp}/services`);
  const jobs = page.getByRole("search", { name: "Find job cards" });
  await jobs
    .getByLabel("Job number, item, customer name or phone")
    .fill(`Synthetic ${tag} 00`);
  await jobs.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.getByRole("link", { name: /^JOB-/ })).toHaveCount(1);
  await page.goto(`${erp}/services/intake?request=${randomUUID()}`);
  await expect(page.getByText("Request not available")).toBeVisible();
});

test("a walk-in customer is found by phone, or added, and the job card names them", async ({
  page,
}) => {
  test.setTimeout(240000);
  const tag = `wk${randomInt(100000, 999999)}`;
  const name = `Synthetic walk-in ${tag}`;
  const contact = phone();
  await signIn(page);
  await page.goto(`${erp}/services/intake`);
  await page.getByLabel("Search by name or phone").fill(contact);
  await page.getByRole("button", { name: "Find contact" }).click();
  await expect(page.getByText("No contact matches")).toBeVisible();
  await page.getByLabel("New contact name").fill(name);
  await page
    .getByRole("button", { name: "Add contact to this branch" })
    .click();
  await expect(page.getByLabel("Customer", { exact: true })).toBeVisible();
  await page
    .getByLabel("Customer", { exact: true })
    .selectOption({ label: name });
  await page
    .getByLabel("Service type")
    .selectOption({ label: "Demo service assessment" });
  await page.getByLabel("Item description").fill(`Walk-in ${tag}`);
  await page.getByLabel("Condition at intake").fill("Synthetic intact item");
  await page.getByLabel("Work instructions").fill("Assess the synthetic piece");
  await page.getByLabel("Expected collector name").fill(name);
  await page.getByLabel(/Due date and time/).fill("2030-01-15T10:30");
  await page
    .getByRole("button", { name: "Create job and issue receipt" })
    .click();
  await expect(page.getByRole("status")).toContainText("Intake recorded");
  await page.goto(`${erp}/services`);
  const jobs = page.getByRole("search", { name: "Find job cards" });
  await jobs.getByLabel("Job number, item, customer name or phone").fill(name);
  await jobs.getByRole("button", { name: "Apply filters" }).click();
  const card = page.locator("article").filter({ hasText: `Walk-in ${tag}` });
  await expect(card).toContainText(name);
  await expect(card).toContainText("Unassigned");
  await expect(card).toContainText("Due 15 Jan 2030");
  await expect(card).toContainText("(Nairobi)");
});

test("service types can be priced, repriced, cleared and retired from the public listing", async ({
  page,
}) => {
  test.setTimeout(240000);
  const name = `Synthetic type ${randomInt(100000, 999999)}`;
  await signIn(page);
  await page.goto(`${erp}/services/types`);
  await page.getByText("Add a service type", { exact: true }).click();
  await page.getByLabel("Service name").first().fill(name);
  await page.getByLabel("Indicative price (KES, optional)").fill("1500");
  await page.getByRole("button", { name: "Add service type" }).click();
  const section = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name, exact: true }) });
  await expect(section).toContainText("KES 1,500");
  await page.goto(`${shop}/services`);
  const offering = page.locator("aside").getByText(name, { exact: true });
  await expect(offering).toBeVisible();
  await expect(offering.locator("..")).toContainText("KES 1,500");
  await expect(
    page
      .getByLabel("Service", { exact: true })
      .getByRole("option", { name, exact: true }),
  ).toHaveCount(1);

  await page.goto(`${erp}/services/types`);
  await section.getByText(`Edit ${name}`, { exact: true }).click();
  await section
    .getByLabel("Indicative price (KES). Leave blank for none")
    .fill("1750.5");
  await section.getByRole("button", { name: `Save ${name}` }).click();
  await expect(section.getByRole("status")).toContainText("Service saved");
  await expect(section).toContainText("KES 1,750.5");
  await section
    .getByLabel("Indicative price (KES). Leave blank for none")
    .fill("");
  await section.getByRole("button", { name: `Save ${name}` }).click();
  await expect(section).toContainText("No indicative price");

  await section.getByRole("button", { name: `Retire ${name}` }).click();
  await expect(section.getByText("Retired", { exact: true })).toBeVisible();
  await page.goto(`${shop}/services`);
  await expect(page.getByText(name, { exact: true })).toHaveCount(0);
  await page.goto(`${erp}/services/types`);
  await section.getByRole("button", { name: `Reactivate ${name}` }).click();
  await expect(section.getByText("Offered", { exact: true })).toBeVisible();
});

test("a two-line quote keeps its entries on error and reaches the customer with exact totals", async ({
  page,
  request,
}) => {
  test.setTimeout(240000);
  const tag = `qt${randomInt(100000, 999999)}`;
  const [contact] = await createRequests(request, tag, 1);
  await signIn(page);
  await findRequests(page, tag);
  await page.getByRole("link", { name: "Record intake" }).click();
  const { jobId, code } = await recordIntake(
    page,
    `Synthetic ${tag} 00`,
    contact,
  );
  await page.goto(`${erp}/services/jobs/${jobId}`);
  await expect(page.getByRole("main")).toContainText(`Synthetic ${tag} 00`);
  await page.getByText("Update work stage", { exact: true }).click();
  await page.getByLabel("Next status").selectOption("ASSESSMENT");
  await page.getByRole("button", { name: "Update status" }).click();
  await page.getByText("Issue a quote revision").click();
  await page.getByLabel("Work scope").fill("Synthetic edge repair with trim");
  await page.getByLabel("Line description").fill("Synthetic labour");
  await page.getByLabel("Quantity", { exact: true }).fill("2");
  await page.getByLabel("Unit price (KES)").fill("60.20");
  await page.getByRole("button", { name: "Add another line" }).click();
  await page.getByLabel("Description for line 2").fill("Synthetic trim");
  await page.getByLabel("Price for line 2 (KES)").fill("15.05");
  await page.getByLabel("Agreed deposit (KES, optional)").fill("999");
  await page.getByRole("button", { name: "Issue quote", exact: true }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "deposit cannot be more than the quote total",
  );
  await expect(page.getByLabel("Line description")).toHaveValue(
    "Synthetic labour",
  );
  await expect(page.getByLabel("Price for line 2 (KES)")).toHaveValue("15.05");
  await expect(page.getByLabel("Work scope")).toHaveValue(
    "Synthetic edge repair with trim",
  );
  await page.getByLabel("Agreed deposit (KES, optional)").fill("20");
  await page.getByRole("button", { name: "Issue quote", exact: true }).click();
  await expect(page.getByText("KES 135.45").first()).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "Synthetic trim" }),
  ).toBeVisible();
  await expect(
    page.getByText("Awaiting customer approval", { exact: true }).first(),
  ).toBeVisible();

  await page.goto(`${shop}/services/status`);
  await page.getByLabel("Job ID from receipt").fill(jobId);
  await page.getByLabel("Private service code").fill(code);
  await page.getByRole("button", { name: "Open job card" }).click();
  await expect(page.getByText(/2 × Synthetic labour/)).toBeVisible();
  await expect(page.getByText(/1 × Synthetic trim/)).toBeVisible();
  await expect(
    page.locator("dl > div").filter({ hasText: "Total" }).first(),
  ).toContainText("KES 135.45");
  await page.getByLabel("Your decision").selectOption("APPROVED");
  await page.getByLabel(/I have reviewed this revision/).check();
  await page.getByRole("button", { name: "Record decision" }).click();
  await expect(
    page.getByText("Decision: Approved", { exact: true }),
  ).toBeVisible();
  await page.goto(`${erp}/services/jobs/${jobId}`);
  await expect(
    page.locator("dl > div").filter({ hasText: "Approved total" }),
  ).toContainText("KES 135.45");
});

test("technicians cannot reach the service desk and see only their own queue controls", async ({
  page,
}) => {
  test.setTimeout(150000);
  await signIn(page, "technician");
  await page.goto(`${erp}/services`);
  await expect(page).toHaveURL(/\/restricted/);
  await page.goto(`${erp}/services/types`);
  await expect(page).toHaveURL(/\/restricted/);
  await page.goto(`${erp}/work`);
  await expect(page.getByRole("heading", { name: "My jobs" })).toBeVisible();
  await expect(
    page.getByRole("search", { name: "Find assigned jobs" }),
  ).toBeVisible();
  await expect(page.getByLabel("Job number or item")).toBeVisible();
  await expect(page.getByText(/customer name or phone/i)).toHaveCount(0);
});

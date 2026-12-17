import { test, expect, type Locator, type Page } from "@playwright/test";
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

// On the narrowest supported phone the whole price, or its absence, stays inside the row.
async function priceFitsNarrowPhone(page: Page, row: Locator, text: string) {
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 320, height: 800 });
  const value = row.getByText(text, { exact: true });
  await expect(value).toBeVisible();
  const [box, edge] = await Promise.all([
    value.boundingBox(),
    row.boundingBox(),
  ]);
  expect(box!.x + box!.width).toBeLessThanOrEqual(edge!.x + edge!.width);
  await page.setViewportSize(size);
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

// Retired services are listed after every offered one, then by name. Fifty retired fillers named to sort
// before "Synthetic type …" put any retired synthetic type at least one full page (50 rows) past the
// place it held while offered, whatever else the database holds. Fixed names keep reruns from adding more.
async function retiredFillers(
  request: import("@playwright/test").APIRequestContext,
) {
  await takeStaffLoginSlot();
  const login = await request.post(`${api}/auth/login`, {
    data: { email: "admin@example.test", password: process.env.SEED_PASSWORD },
  });
  expect(login.status()).toBe(200);
  const headers = { authorization: `Bearer ${(await login.json()).token}` };
  const names = Array.from(
    { length: 50 },
    (_, i) => `Synthetic retired filler ${String(i).padStart(2, "0")}`,
  );
  const listed = async () => {
    const r = await request.get(`${api}/admin/service-types`, {
      headers,
      params: { q: "Synthetic retired filler", limit: 100 },
    });
    expect(r.ok()).toBeTruthy();
    return (
      (await r.json()).items as { id: string; name: string; active: boolean }[]
    ).filter((t) => names.includes(t.name));
  };
  const known = new Set((await listed()).map((t) => t.name));
  for (const name of names.filter((n) => !known.has(n))) {
    const r = await request.post(`${api}/admin/service-types`, {
      headers,
      data: { name, kind: "SERVICE" },
    });
    // 409: a parallel run created it first.
    expect(r.ok() || r.status() === 409, `${name}: ${r.status()}`).toBeTruthy();
  }
  const fillers = await listed();
  expect(fillers).toHaveLength(50);
  for (const t of fillers.filter((f) => f.active)) {
    const r = await request.patch(`${api}/admin/service-types/${t.id}`, {
      headers,
      data: { active: false },
    });
    expect(r.ok()).toBeTruthy();
  }
  return async (id: string) =>
    request.patch(`${api}/admin/service-types/${id}`, {
      headers,
      data: { active: false },
    });
}

test("service types can be priced, repriced, cleared, retired past their page and reactivated from the public listing", async ({
  page,
  request,
}) => {
  test.setTimeout(240000);
  const retire = await retiredFillers(request);
  const name = `Synthetic type ${randomInt(100000, 999999)}`;
  const section = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name, exact: true }) });
  const current = section
    .getByRole("status")
    .filter({ hasText: /^(Offered|Retired)/ });
  await signIn(page);
  await page.goto(`${erp}/services/types`);
  await page.getByText("Add a service type", { exact: true }).click();
  await page.getByLabel("Service name").first().fill(name);
  await page.getByLabel("Indicative price (KES, optional)").fill("1500");
  await page.getByRole("button", { name: "Add service type" }).click();
  // The new service opens by itself, wherever it sorts, with its current public state.
  await expect(
    page.getByRole("heading", { name: "Selected service" }),
  ).toBeVisible();
  const id = new URL(page.url()).searchParams.get("service");
  expect(id).toMatch(uuid);
  await expect(section).toContainText("KES 1,500");
  await expect(current).toHaveText(
    "Offered: customers can choose it on the public request form.",
  );
  await page.goto(`${shop}/services`);
  const service = page.getByLabel("Service", { exact: true });
  await expect(service.getByRole("option", { name, exact: true })).toHaveCount(
    1,
  );
  await service.selectOption({ label: name });
  await expect(page.locator("#service-type-hint")).toContainText(
    "Indicative price: KES 1,500",
  );

  // Staff reach it in the full list page by page, as at the desk.
  await page.goto(`${erp}/services/types`);
  // The list can still be streaming after load; read each page only once it shows its range.
  await expect(page.getByText(/^Showing 1–\d+ of \d+$/)).toBeVisible();
  for (let offset = 50; !(await section.isVisible()); offset += 50) {
    await page.getByRole("link", { name: "Next services" }).click();
    await expect(page.getByText(`Showing ${offset + 1}–`)).toBeVisible();
  }
  const offeredOn = page.url();
  await section.getByText(`Edit ${name}`, { exact: true }).click();
  await section
    .getByLabel("Indicative price (KES). Leave blank for none")
    .fill("1750.5");
  await section.getByRole("button", { name: `Save ${name}` }).click();
  await expect(section.getByRole("status")).toContainText("Service saved");
  await expect(section).toContainText("KES 1,750.5");
  await section
    .getByLabel("Indicative price (KES). Leave blank for none")
    .fill("999999999999.99");
  await section.getByRole("button", { name: `Save ${name}` }).click();
  await expect(section).toContainText("KES 999,999,999,999.99");
  await priceFitsNarrowPhone(page, section, "KES 999,999,999,999.99");
  await section
    .getByLabel("Indicative price (KES). Leave blank for none")
    .fill("");
  await section.getByRole("button", { name: `Save ${name}` }).click();
  await expect(section).toContainText("No indicative price");
  await priceFitsNarrowPhone(page, section, "No indicative price");
  expect(page.url()).toBe(offeredOn);

  await section.getByRole("button", { name: `Retire ${name}` }).click();
  await expect(section.getByText("Retired", { exact: true })).toBeVisible();
  await expect(current).toHaveText(
    "Retired: it is not on the public request form or walk-in intake. Existing requests and jobs keep it.",
  );
  await expect(section).toContainText("No indicative price");
  // Retiring moved it at least a full page, off the page it was retired from.
  await page.goto(offeredOn);
  await expect(page.getByText(/^Showing \d+–\d+ of \d+$/)).toBeVisible();
  await expect(section).toHaveCount(0);
  await page.goto(`${shop}/services`);
  await expect(page.getByText(name, { exact: true })).toHaveCount(0);
  await expect(service.getByRole("option", { name, exact: true })).toHaveCount(
    0,
  );

  await page.goto(`${erp}/services/types`);
  const find = page.getByRole("search", { name: "Find service types" });
  await find.getByLabel("Name of the service").fill(name);
  await find.getByRole("button", { name: "Apply filters" }).click();
  await expect(section.getByText("Retired", { exact: true })).toBeVisible();
  await section.getByRole("button", { name: `Reactivate ${name}` }).click();
  await expect(section.getByText("Offered", { exact: true })).toBeVisible();
  await expect(current).toHaveText(
    "Offered: customers can choose it on the public request form.",
  );
  await page.getByRole("link", { name: "Back to all services" }).click();
  await expect(
    page.getByRole("heading", { name: "Services offered" }),
  ).toBeVisible();
  await expect(page.getByText(/^Showing 1–\d+ of \d+$/)).toBeVisible();
  await page.goto(`${shop}/services`);
  await expect(service.getByRole("option", { name, exact: true })).toHaveCount(
    1,
  );
  await service.selectOption({ label: name });
  await expect(page.locator("#service-type-hint")).toContainText(
    "No indicative price for this service",
  );
  // Leave it retired so repeated runs never crowd the public form's 200-service listing.
  expect((await retire(id!)).ok()).toBeTruthy();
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

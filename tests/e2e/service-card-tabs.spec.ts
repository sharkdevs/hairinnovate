import {
  test,
  expect,
  devices,
  type Browser,
  type Page,
} from "@playwright/test";
import { randomInt } from "node:crypto";
import { takeStaffLoginSlot } from "./staff-login-window";

const shop = process.env.STOREFRONT_URL ?? "http://127.0.0.1:3100",
  erp = process.env.ERP_URL ?? "http://127.0.0.1:3101";
const phone = () => `+2547${randomInt(10000000, 99999999)}`;

async function signIn(page: Page) {
  const password = process.env.SEED_PASSWORD;
  expect(password, "Local SEED_PASSWORD is required").toBeTruthy();
  await page.goto(`${erp}/login`);
  await page.getByLabel("Email address").fill("admin@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password!);
  await takeStaffLoginSlot();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
}

const receiptValue = (page: Page, label: string) =>
  page.getByText(label, { exact: true }).locator("..").locator("dd");

// A walk-in job for a new synthetic contact, quoted and waiting for the customer's decision.
async function quotedJob(staff: Page, label: string) {
  const name = `Synthetic card ${label}`;
  await staff.goto(`${erp}/services/intake`);
  await staff.getByLabel("Search by name or phone").fill(phone());
  await staff.getByRole("button", { name: "Find contact" }).click();
  await staff.getByLabel("New contact name").fill(name);
  await staff
    .getByRole("button", { name: "Add contact to this branch" })
    .click();
  await staff
    .getByLabel("Customer", { exact: true })
    .selectOption({ label: name });
  await staff
    .getByLabel("Service type")
    .selectOption({ label: "Demo service assessment" });
  await staff.getByLabel("Item description").fill(`Card ${label}`);
  await staff.getByLabel("Condition at intake").fill("Synthetic intact item");
  await staff.getByLabel("Work instructions").fill("Assess the piece");
  await staff.getByLabel("Expected collector name").fill(name);
  await staff
    .getByRole("button", { name: "Create job and issue receipt" })
    .click();
  await expect(staff.getByRole("status")).toContainText("Intake recorded");
  const jobNumber = await receiptValue(staff, "Job number").innerText();
  const jobId = await receiptValue(staff, "Job ID").innerText();
  await staff.getByText("Reveal private code").click();
  const code = await staff.locator(".token").innerText();

  await staff.goto(`${erp}/services/jobs/${jobId}`);
  await staff.getByText("Update work stage", { exact: true }).click();
  await staff.getByLabel("Next status").selectOption("ASSESSMENT");
  await staff.getByRole("button", { name: "Update status" }).click();
  await staff.getByText("Issue a quote revision").click();
  await staff.getByLabel("Work scope").fill(`Synthetic repair ${label}`);
  await staff.getByLabel("Line description").fill(`Labour ${label}`);
  await staff.getByLabel("Quantity", { exact: true }).fill("1");
  await staff.getByLabel("Unit price (KES)").fill("250");
  await staff.getByRole("button", { name: "Issue quote", exact: true }).click();
  await expect(
    staff.getByText("Awaiting customer approval", { exact: true }).first(),
  ).toBeVisible();
  return { jobNumber, jobId, code, line: `1 × Labour ${label}` };
}

async function submitLookup(page: Page, reference: string, code: string) {
  await page.getByLabel("Job number or job ID from receipt").fill(reference);
  await page.getByLabel("Private service code").fill(code);
  await page.getByRole("button", { name: "Open job card" }).click();
}

// Only for a device with no job open: the status page shows the lookup form only then.
async function lookup(page: Page, reference: string, code: string) {
  await page.goto(`${shop}/services/status`);
  await submitLookup(page, reference, code);
}

async function decide(page: Page) {
  await page.getByLabel("Your decision").selectOption("APPROVED");
  await page.getByLabel(/I have reviewed this revision/).check();
  await page.getByRole("button", { name: "Record decision" }).click();
}

// One device: both tabs share the same cookies, as two tabs in one phone or desktop browser do.
async function device(browser: Browser, mobile: boolean) {
  const context = await browser.newContext(
    mobile ? devices["Pixel 7"] : devices["Desktop Chrome"],
  );
  return { context, first: await context.newPage() };
}

test("a job card left open in another tab can't decide or close the job that replaced it, and the open card still can", async ({
  page: staff,
  browser,
}, testInfo) => {
  test.setTimeout(360000);
  const mobile = testInfo.project.name === "mobile";
  const tag = `ct${randomInt(100000, 999999)}`;
  await signIn(staff);
  const a = await quotedJob(staff, `${tag} A`);
  const b = await quotedJob(staff, `${tag} B`);

  const shopper = await device(browser, mobile);
  const { first } = shopper;
  try {
    await lookup(first, a.jobNumber.toLowerCase(), a.code);
    await expect(first.getByText(a.jobNumber, { exact: true })).toBeVisible();
    await expect(first.getByText(a.line)).toBeVisible();
    // A second tab on the same device shares the open job, so it shows card A. The shopper closes A
    // there and opens a different job from an earlier receipt's job ID; the first tab still shows A.
    const second = await shopper.context.newPage();
    await second.goto(`${shop}/services/status`);
    await expect(second.getByText(a.jobNumber, { exact: true })).toBeVisible();
    await second
      .getByRole("button", { name: "Close job on this device" })
      .click();
    await expect(
      second.getByLabel("Job number or job ID from receipt"),
    ).toBeVisible();
    await submitLookup(second, b.jobId, b.code);
    await expect(second.getByText(b.jobNumber, { exact: true })).toBeVisible();
    await expect(first.getByText(a.jobNumber, { exact: true })).toBeVisible();

    // The first tab still shows job A; neither of its buttons may act on job B.
    await decide(first);
    const decision = first
      .getByRole("main")
      .getByRole("alert")
      .filter({ hasText: "your decision was not recorded" });
    await expect(decision).toContainText(
      "This job is no longer open on this device",
    );
    await expect(decision).not.toContainText("revised");
    await expect(
      first.getByText("Decision: Approved", { exact: true }),
    ).toHaveCount(0);
    await first
      .getByRole("button", { name: "Close job on this device" })
      .click();
    await expect(
      first
        .getByRole("main")
        .getByRole("alert")
        .filter({ hasText: "No job was closed by this action" }),
    ).toBeVisible();

    await second.reload();
    await expect(second.getByText(b.jobNumber, { exact: true })).toBeVisible();
    await expect(second.getByText(b.line)).toBeVisible();
    await expect(
      second.getByText("Decision: Approved", { exact: true }),
    ).toHaveCount(0);
    // Staff still see both jobs waiting: nothing was recorded against either.
    for (const job of [a, b]) {
      await staff.goto(`${erp}/services/jobs/${job.jobId}`);
      await expect(staff.locator("p.pill").first()).toHaveText(
        "Awaiting customer approval",
      );
    }

    // The card that is open now decides and closes normally, including one opened by job ID.
    await decide(second);
    await expect(
      second.getByText("Decision: Approved", { exact: true }),
    ).toBeVisible();
    for (const page of [first, second])
      for (const job of [a, b]) {
        const html = await page.content();
        expect(html).not.toContain(job.jobId);
        expect(html).not.toContain(job.code);
      }
    await second
      .getByRole("button", { name: "Close job on this device" })
      .click();
    await expect(
      second.getByLabel("Job number or job ID from receipt"),
    ).toBeVisible();

    // Reopened by its lowercase number, job A is the open card again and its own decision counts.
    await lookup(first, a.jobNumber.toLowerCase(), a.code);
    await expect(first.getByText(a.jobNumber, { exact: true })).toBeVisible();
    await decide(first);
    await expect(
      first.getByText("Decision: Approved", { exact: true }),
    ).toBeVisible();
    if (mobile) {
      const overflow = await first.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow).toBeLessThanOrEqual(1);
    }
    await first
      .getByRole("button", { name: "Close job on this device" })
      .click();
    await expect(
      first.getByLabel("Job number or job ID from receipt"),
    ).toBeVisible();
  } finally {
    await shopper.context.close();
  }
});

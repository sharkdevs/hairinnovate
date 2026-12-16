import { test, expect, type Page } from "@playwright/test";
import { randomInt } from "node:crypto";
import { takeStaffLoginSlot } from "./staff-login-window";

const shop = process.env.STOREFRONT_URL ?? "http://127.0.0.1:3100",
  erp = process.env.ERP_URL ?? "http://127.0.0.1:3101";
const phone = () => `+2547${randomInt(10000000, 99999999)}`;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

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

const receiptValue = (page: Page, label: string) =>
  page.getByText(label, { exact: true }).locator("..").locator("dd");

async function lookup(page: Page, reference: string, code: string) {
  await page.goto(`${shop}/services/status`);
  await page.getByLabel("Job number or job ID from receipt").fill(reference);
  await page.getByLabel("Private service code").fill(code);
  await page.getByRole("button", { name: "Open job card" }).click();
}

test("a walk-in submitted twice records one job, and the customer follows it by the readable job number", async ({
  page,
}) => {
  test.setTimeout(300000);
  const tag = `rc${randomInt(100000, 999999)}`;
  const name = `Synthetic receipt ${tag}`;
  await signIn(page);
  await page.goto(`${erp}/services/intake`);
  await page.getByLabel("Search by name or phone").fill(phone());
  await page.getByRole("button", { name: "Find contact" }).click();
  await page.getByLabel("New contact name").fill(name);
  await page
    .getByRole("button", { name: "Add contact to this branch" })
    .click();
  await page
    .getByLabel("Customer", { exact: true })
    .selectOption({ label: name });
  await page
    .getByLabel("Service type")
    .selectOption({ label: "Demo service assessment" });
  await page.getByLabel("Item description").fill(`Receipt ${tag}`);
  await page.getByLabel("Condition at intake").fill("Synthetic intact item");
  await page.getByLabel("Work instructions").fill("Assess the synthetic piece");
  await page.getByLabel("Expected collector name").fill(name);

  // Two submissions of the same rendered form, as a double click or a retry would send.
  const submit = page.getByRole("button", {
    name: "Create job and issue receipt",
  });
  await submit.evaluate((button) => {
    const form = (button as HTMLButtonElement).form!;
    form.requestSubmit(button as HTMLButtonElement);
    form.requestSubmit(button as HTMLButtonElement);
  });
  await expect(page.getByRole("status")).toContainText("Intake recorded");
  await expect(submit).toHaveCount(0);
  const jobNumber = await receiptValue(page, "Job number").innerText();
  const jobId = await receiptValue(page, "Job ID").innerText();
  expect(jobNumber).toMatch(/^JOB-[0-9A-F]{16}$/);
  expect(jobId).toMatch(uuid);
  await page.getByText("Reveal private code").click();
  const code = await page.locator(".token").innerText();
  expect(code.length).toBeGreaterThan(10);

  await page.goto(`${erp}/services`);
  const jobs = page.getByRole("search", { name: "Find job cards" });
  await jobs.getByLabel("Job number, item, customer name or phone").fill(name);
  await jobs.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.getByRole("link", { name: /^JOB-/ })).toHaveCount(1);

  await page.goto(`${erp}/services/jobs/${jobId}`);
  await page.getByText("Update work stage", { exact: true }).click();
  await page.getByLabel("Next status").selectOption("ASSESSMENT");
  await page.getByRole("button", { name: "Update status" }).click();
  await page.getByText("Issue a quote revision").click();
  await page.getByLabel("Work scope").fill("Synthetic receipt repair");
  await page.getByLabel("Line description").fill("Synthetic labour");
  await page.getByLabel("Quantity", { exact: true }).fill("1");
  await page.getByLabel("Unit price (KES)").fill("250");
  await page.getByRole("button", { name: "Issue quote", exact: true }).click();
  await expect(
    page.getByText("Awaiting customer approval", { exact: true }).first(),
  ).toBeVisible();

  // The customer sees the number, never needs the job ID, and a wrong code or receipt is refused.
  // Scoped to the page's own rejection: Next's route announcer is also role=alert once hydrated.
  const refused = page.getByRole("main").getByRole("alert").filter({
    hasText:
      "We couldn’t open that record. Check your reference and private access code.",
  });
  await lookup(page, jobNumber, "not-the-private-code");
  await expect(refused).toBeVisible();
  await expect(page.getByLabel("Private service code")).toBeVisible();
  await lookup(page, "JOB-0000000000000000", code);
  await expect(refused).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText(jobId);
  await lookup(page, jobNumber.toLowerCase(), code);
  await expect(page.getByText(jobNumber, { exact: true })).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText(jobId);
  await expect(page.getByText(/1 × Synthetic labour/)).toBeVisible();
  await page.getByLabel("Your decision").selectOption("APPROVED");
  await page.getByLabel(/I have reviewed this revision/).check();
  await page.getByRole("button", { name: "Record decision" }).click();
  await expect(
    page.getByText("Decision: Approved", { exact: true }),
  ).toBeVisible();

  // Receipts printed before the job number was shown still work with the job ID.
  await page.getByRole("button", { name: "Close job on this device" }).click();
  await expect(
    page.getByLabel("Job number or job ID from receipt"),
  ).toBeVisible();
  await lookup(page, jobId, code);
  await expect(page.getByText(jobNumber, { exact: true })).toBeVisible();
  await expect(page.getByText("Decision: Approved")).toBeVisible();
});

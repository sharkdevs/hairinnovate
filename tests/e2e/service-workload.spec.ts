import { test, expect, type Page } from "@playwright/test";
import { randomInt } from "node:crypto";
import { takeStaffLoginSlot } from "./staff-login-window";

const erp = process.env.ERP_URL ?? "http://127.0.0.1:3101";
const phone = () => `+2547${randomInt(10000000, 99999999)}`;
const nairobiToday = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Nairobi" }).format(
    new Date(),
  );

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

const card = (page: Page, label: string) =>
  page.locator(".stat").filter({ hasText: label });
const count = async (page: Page, label: string) =>
  Number(await card(page, label).locator("strong").innerText());

// A walk-in job for a new synthetic contact, with a Nairobi due date and time.
async function walkIn(page: Page, tag: string, due: string) {
  const name = `Synthetic workload ${tag}`;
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
  await page.getByLabel("Item description").fill(`Workload ${tag}`);
  await page.getByLabel("Condition at intake").fill("Synthetic intact item");
  await page.getByLabel("Work instructions").fill("Assess the synthetic piece");
  await page.getByLabel("Expected collector name").fill(name);
  await page.getByLabel(/Due date and time/).fill(due);
  await page
    .getByRole("button", { name: "Create job and issue receipt" })
    .click();
  await expect(page.getByRole("status")).toContainText("Intake recorded");
}

test("the dashboard workload counts overdue and due-today jobs and links to the matching job cards", async ({
  page,
}) => {
  test.setTimeout(240000);
  const tag = `wl${randomInt(100000, 999999)}`;
  await signIn(page);
  await expect(
    page.getByRole("heading", { name: "Service workload" }),
  ).toBeVisible();
  await expect(card(page, "Open jobs")).toBeVisible();
  const before = {
    overdue: await count(page, "Overdue"),
    today: await count(page, "Due today"),
    unassigned: await count(page, "Unassigned"),
  };

  await walkIn(page, `${tag} overdue`, "2020-01-15T10:30");
  await walkIn(page, `${tag} today`, `${nairobiToday()}T23:00`);
  await page.goto(erp);
  expect(await count(page, "Overdue")).toBe(before.overdue + 1);
  expect(await count(page, "Due today")).toBe(before.today + 1);
  expect(await count(page, "Unassigned")).toBe(before.unassigned + 2);

  await page.getByRole("link", { name: "View overdue jobs" }).click();
  await expect(page).toHaveURL(/jf=overdue/);
  const focus = page.getByLabel("Due date or assignment (open jobs only)");
  await expect(focus).toHaveValue("overdue");
  await expect(
    page.locator("article").filter({ hasText: `Workload ${tag} overdue` }),
  ).toBeVisible();
  await expect(page.getByText(`Workload ${tag} today`)).toHaveCount(0);

  await page.goto(erp);
  await page.getByRole("link", { name: "View due today jobs" }).click();
  await expect(page).toHaveURL(/jf=today/);
  await expect(
    page.locator("article").filter({ hasText: `Workload ${tag} today` }),
  ).toBeVisible();
  await expect(page.getByText(`Workload ${tag} overdue`)).toHaveCount(0);

  // Clear search drops the search and the focus but deliberately keeps the applied status.
  const jobs = page.getByRole("search", { name: "Find job cards" }),
    jobSearch = jobs.getByLabel("Job number, item, customer name or phone"),
    show = jobs.getByLabel("Show", { exact: true }),
    apply = jobs.getByRole("button", { name: "Apply filters" });
  await jobSearch.fill(tag);
  await show.selectOption("ALL");
  await apply.click();
  await expect(page).toHaveURL(/[?&]js=ALL(&|$)/);
  await expect(focus).toHaveValue("today");
  await expect(
    page.locator("article").filter({ hasText: `Workload ${tag} today` }),
  ).toBeVisible();
  await expect(page.getByText(`Workload ${tag} overdue`)).toHaveCount(0);
  await jobs.getByRole("link", { name: "Clear search" }).click();
  await expect(page).toHaveURL(`${erp}/services?js=ALL`);
  await expect(jobSearch).toHaveValue("");
  await expect(show).toHaveValue("ALL");
  await expect(focus).toHaveValue("");
  await jobSearch.fill(tag);
  await apply.click();
  await expect(page).toHaveURL(new RegExp(`[?&]jq=${tag}(&|$)`));
  await expect(show).toHaveValue("ALL");
  await expect(focus).toHaveValue("");
  for (const due of ["overdue", "today"])
    await expect(
      page.locator("article").filter({ hasText: `Workload ${tag} ${due}` }),
    ).toBeVisible();

  await page.goto(erp);
  await page.getByRole("link", { name: "View unassigned jobs" }).click();
  await expect(focus).toHaveValue("unassigned");
  await expect(
    page.locator("article").filter({ hasText: `Workload ${tag} today` }),
  ).toBeVisible();
});

test("a technician's workload covers only their own assigned jobs and links to their queue", async ({
  page,
}) => {
  test.setTimeout(150000);
  await signIn(page, "technician");
  await expect(
    page.getByRole("heading", { name: "Service workload" }),
  ).toBeVisible();
  await expect(page.getByText("Your open jobs")).toBeVisible();
  await expect(card(page, "Unassigned")).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "View unassigned jobs" }),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "View overdue jobs" }).click();
  await expect(page).toHaveURL(/\/work\?focus=overdue/);
  await expect(page.getByRole("heading", { name: "My jobs" })).toBeVisible();
  await expect(
    page.getByLabel("Due date or assignment (open jobs only)"),
  ).toHaveValue("overdue");
  await page.goto(`${erp}/work?focus=unassigned`);
  await expect(
    page.getByLabel("Due date or assignment (open jobs only)"),
  ).toHaveValue("");
});

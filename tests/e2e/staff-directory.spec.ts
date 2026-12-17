import { randomBytes, randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../../apps/api/src/auth/password";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { takeStaffLoginSlot } from "./staff-login-window";

const erp = process.env.ERP_URL ?? "http://127.0.0.1:3101";

async function signIn(page: Page, email: string, password: string) {
  await page.goto(`${erp}/login`);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await takeStaffLoginSlot();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
}

test("branch admin creates staff from the role list and traces the account in audit", async ({
  page,
}) => {
  test.setTimeout(240000);
  const tag = randomUUID();
  const name = `Synthetic colleague ${tag} Z`;
  const email = `team-${tag}@example.test`;
  const password = process.env.SEED_PASSWORD;
  expect(password, "Supply the disposable fixture password").toBeTruthy();
  await page.goto(`${erp}/login`);
  const help = page.getByText("First time here?", { exact: true });
  await help.press("Enter");
  await expect(
    page.getByText(/ask your branch administrator to create your account/i),
  ).toBeVisible();
  await expect(
    page.getByLabel("Authenticator code (if required)"),
  ).toHaveAttribute("autocomplete", "one-time-code");
  await help.press("Enter");
  await page.getByLabel("Email address").fill("admin@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password!);
  await takeStaffLoginSlot();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await page.goto(`${erp}/team?q=${tag}`);
  await expect(page.getByText("No team members found")).toBeVisible();
  await page.getByLabel("Staff name", { exact: true }).fill(name);
  await page.getByLabel("Staff email").fill(email);
  await page
    .getByRole("combobox", { name: "Staff role" })
    .selectOption("sales");
  await page.getByLabel("Initial password").fill(randomUUID());
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(`${erp}/team`);
  const db = new PrismaClient();
  try {
    const { id, branchId } = await db.user.findUniqueOrThrow({
      where: { email },
      select: { id: true, branchId: true },
    });
    const peers = Array.from({ length: 20 }, (_, i) => ({
      name: `Synthetic colleague ${tag} ${i}`,
      email: `fixture-${i}-${tag}@example.test`,
      branchId,
      passwordHash: "synthetic-no-login",
      active: false,
    }));
    await db.user.createMany({ data: peers });
    await db.auditEvent.createMany({
      data: peers.map(() => ({
        actorId: id,
        action: "FixtureReviewed",
        entityType: "User",
        entityId: id,
      })),
    });
    const search = page.getByRole("search");
    await search.getByRole("searchbox").fill(tag);
    await search.getByRole("button", { name: "Search" }).click();
    await page.getByRole("link", { name: "Next team members" }).click();
    await expect(page.getByText("Showing 21–21 of 21")).toBeVisible();
    const member = page.getByText(`${name} · Active`, { exact: true });
    await expect(member).toBeVisible();
    await expect(page.getByText("Roles: sales", { exact: true })).toBeVisible();
    await expect(page.getByText(email, { exact: true })).toBeVisible();
    await member.click();
    await expect(
      page.getByRole("checkbox", { name: /I confirm/ }),
    ).toHaveAttribute("required");
    await expect(
      page.getByRole("button", { name: "Disable sign-in" }),
    ).toBeVisible();
    await page.goto(`${erp}/audit`);
    await search.getByRole("searchbox").fill(id);
    await search.getByRole("button", { name: "Search" }).click();
    await page.getByRole("link", { name: "Next audit events" }).click();
    await expect(page.getByText("Showing 21–21 of 21")).toBeVisible();
    const event = page.getByRole("row").filter({ hasText: id });
    await expect(
      event.getByRole("cell", { name: "UserCreated" }),
    ).toBeVisible();
    await expect(event.getByRole("cell", { name: "Demo admin" })).toBeVisible();
    await expect(event.getByRole("cell").first()).not.toBeEmpty();
    await search.getByRole("searchbox").fill("unsaved query");
    await search.getByRole("link", { name: "Clear search" }).click();
    await expect(page).toHaveURL(`${erp}/audit`);
    await expect(search.getByRole("searchbox")).toHaveValue("");
  } finally {
    await db.$disconnect();
  }
});

test("branch admin corrects a colleague's single role; a stale or other administrator's form is refused, the old session ends and the next sign-in has the new role", async ({
  page,
  browser,
}) => {
  test.setTimeout(300000);
  assertTestEnvironment(process.env);
  const password = process.env.SEED_PASSWORD;
  expect(password, "Supply the disposable fixture password").toBeTruthy();
  const tag = randomUUID();
  const name = `Synthetic role ${tag}`;
  const email = `a-role-${tag}@example.test`;
  const secret = randomBytes(24).toString("base64url");
  const db = new PrismaClient();
  const theirs = await browser.newContext();
  try {
    const admin = await db.user.findUniqueOrThrow({
      where: { email: "admin@example.test" },
      select: { id: true, branchId: true },
    });
    const fixture = async (suffix: string, codes: string[], login = false) =>
      db.user.create({
        data: {
          name: `${name} ${suffix}`,
          email: `${suffix.toLowerCase()}-role-${tag}@example.test`,
          branchId: admin.branchId,
          passwordHash: login
            ? await hashPassword(secret)
            : "synthetic-no-login",
          roles: {
            create: codes.map((code) => ({ role: { connect: { code } } })),
          },
        },
        select: { id: true },
      });
    const { id } = await fixture("A", ["sales"], true);
    await fixture("B", ["sales", "cashier"]);
    await fixture("C", ["manager"]);
    // A second synthetic administrator for the shared-browser switch.
    await fixture("Z", ["admin"], true);

    const colleague = await theirs.newPage();
    await signIn(colleague, email, secret);
    await colleague.goto(`${erp}/pos`);
    await expect(
      colleague.getByRole("heading", { level: 1, name: "Point of sale" }),
    ).toBeVisible();

    await signIn(page, "admin@example.test", password!);
    const list = `${erp}/team?q=${tag}`;
    const row = (on: Page, suffix: string) =>
      on.locator("details").filter({ hasText: `${name} ${suffix}` });
    await page.goto(list);
    // Several roles, or an elevated one, are not offered for correction.
    for (const suffix of ["B", "C"]) {
      await row(page, suffix).locator("summary").click();
      await expect(
        row(page, suffix).getByText(
          "This account’s role can’t be changed here.",
        ),
      ).toBeVisible();
      await expect(
        row(page, suffix).getByRole("button", { name: "Change role" }),
      ).toHaveCount(0);
    }
    const target = row(page, "A");
    await target.locator("summary").click();
    await expect(
      target.getByText("Roles: sales", { exact: true }),
    ).toBeVisible();
    const choice = target.getByLabel("New role");
    for (const code of ["sales", "manager", "admin"])
      await expect(choice.locator(`option[value="${code}"]`)).toHaveCount(0);
    await choice.selectOption("cashier");
    await target.getByLabel(/^Confirm changing/).check();

    // Another tab applies a different correction first; the older form must not overwrite it.
    const second = await page.context().newPage();
    await second.goto(list);
    const first = row(second, "A");
    await first.locator("summary").click();
    await first.getByLabel("New role").selectOption("inventory");
    await first.getByLabel(/^Confirm changing/).check();
    await first.getByRole("button", { name: "Change role" }).click();
    await expect(first.getByRole("status")).toContainText(
      "Role changed to inventory",
    );
    await expect(
      first.getByText("Roles: inventory", { exact: true }),
    ).toBeVisible();
    await second.close();
    await target.getByRole("button", { name: "Change role" }).click();
    await expect(target.getByRole("alert")).toContainText(
      "role changed after the page loaded",
    );
    const recorded = async () => ({
      roles: await db.userRole.findMany({
        where: { userId: id },
        select: { role: { select: { code: true } } },
      }),
      audits: await db.auditEvent.findMany({
        where: { entityId: id, action: "UserRoleChanged" },
        select: { actorId: true, details: true },
      }),
      user: await db.user.findUniqueOrThrow({
        where: { id },
        select: { active: true, accessVersion: true },
      }),
    });
    const applied = await recorded();
    expect(applied).toEqual({
      roles: [{ role: { code: "inventory" } }],
      audits: [
        { actorId: admin.id, details: { from: "sales", to: "inventory" } },
      ],
      user: { active: true, accessVersion: 1 },
    });

    // On a shared browser another administrator signs in; the forms the first one opened send nothing.
    await page.goto(list);
    await target.locator("summary").click();
    const correction = target.locator("form").filter({
      has: page.getByRole("button", { name: "Change role" }),
    });
    const access = target.locator("form").filter({
      has: page.getByRole("button", { name: "Disable sign-in" }),
    });
    const create = page.locator("#create-staff form");
    const unsent = `unsent-${tag}@example.test`;
    await correction.getByLabel("New role").selectOption("support");
    await correction.getByLabel(/^Confirm changing/).check();
    await access.getByLabel(/^I confirm the change to/).check();
    await create.getByLabel("Staff name").fill(`${name} unsent`);
    await create.getByLabel("Staff email").fill(unsent);
    await create.getByLabel("Staff role").selectOption("sales");
    await create
      .getByLabel("Initial password")
      .fill(randomBytes(18).toString("base64url"));
    const other = await page.context().newPage();
    await signIn(other, `z-role-${tag}@example.test`, secret);
    for (const [form, button] of [
      [correction, "Change role"],
      [access, "Disable sign-in"],
      [create, "Create account"],
    ] as const) {
      await form.getByRole("button", { name: button }).click();
      await expect(form.getByRole("alert")).toContainText(
        "opened under a different staff sign-in",
      );
    }
    expect(await recorded()).toEqual(applied);
    expect(await db.user.count({ where: { email: unsent } })).toBe(0);
    await other.goto(list);
    const own = row(other, "Z");
    await own.locator("summary").click();
    await expect(
      own.getByText("You cannot change your own sign-in access."),
    ).toBeVisible();
    await expect(own.getByRole("button", { name: "Change role" })).toHaveCount(
      0,
    );
    await other.close();

    await page.goto(`${erp}/audit?q=${id}`);
    const event = page.getByRole("row").filter({ hasText: "UserRoleChanged" });
    await expect(event).toHaveCount(1);
    await expect(event.getByRole("cell", { name: "Demo admin" })).toBeVisible();
    await expect(event).not.toContainText("inventory");

    // The colleague's earlier session no longer works; a new sign-in carries only the new role.
    await colleague.reload();
    await expect(colleague).toHaveURL(/\/login(\?|$)/);
    await signIn(colleague, email, secret);
    await colleague.goto(`${erp}/pos`);
    await expect(colleague).toHaveURL(`${erp}/restricted`);
    await colleague.goto(`${erp}/inventory`);
    await expect(
      colleague.getByRole("heading", { level: 1, name: "Inventory" }),
    ).toBeVisible();
  } finally {
    await theirs.close();
    await db.$disconnect();
  }
});

import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { takeStaffLoginSlot } from "./staff-login-window";

const erp = process.env.ERP_URL ?? "http://127.0.0.1:3101";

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

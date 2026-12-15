import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { hashPassword } from "../../apps/api/src/auth/password";
import { processOfflineNotice } from "../../apps/api/src/operations/notice-delivery";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { takeStaffLoginSlot } from "./staff-login-window";

test("staff can withdraw consent before a service notice is recorded and inspect the suppressed outcome", async ({
  page,
}) => {
  test.setTimeout(150000);
  assertTestEnvironment(process.env);
  const db = new PrismaClient();
  const erp = "http://127.0.0.1:3101",
    tag = randomUUID();
  const email = `notices-${tag}@example.invalid`,
    password = randomBytes(24).toString("base64url");
  let branchId: string | undefined;
  try {
    const branch = await db.branch.create({
      data: {
        code: `notice-${tag}`,
        name: "Synthetic notice desk",
        organisation: {
          create: { code: `notice-${tag}`, name: "Synthetic notice browser" },
        },
      },
    });
    branchId = branch.id;
    await db.user.create({
      data: {
        name: "Synthetic notice receptionist",
        email,
        passwordHash: await hashPassword(password),
        branchId,
        roles: { create: { role: { connect: { code: "reception" } } } },
      },
    });

    await page.goto(`${erp}/login`);
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await takeStaffLoginSlot();
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(
      page.getByRole("heading", { name: "Dashboard" }),
    ).toBeVisible();
    await page.goto(`${erp}/customers`);
    await page.getByLabel("Full name").fill("Synthetic notice customer");
    await page
      .getByLabel("Phone number", { exact: true })
      .fill(`+999${randomInt(100000000, 999999999)}`);
    await page.getByRole("button", { name: "Find or add customer" }).click();
    await expect(
      page.getByRole("heading", { name: "Synthetic notice customer" }),
    ).toBeVisible();
    const profile = page.url();

    const decide = async (choice: "GRANTED" | "WITHDRAWN") => {
      await page.getByText("Record consent decision", { exact: true }).click();
      await page.getByLabel("Channel", { exact: true }).selectOption("SMS");
      await page.getByLabel("Customer decision").selectOption(choice);
      await page
        .getByLabel("Evidence", { exact: true })
        .fill("Synthetic in-person preference");
      await page.getByRole("button", { name: "Save decision" }).click();
      await expect(
        page.getByText(
          choice === "GRANTED" ? /^Granted: Sms/ : /^Withdrawn: Sms/,
        ),
      ).toBeVisible();
    };
    await decide("GRANTED");
    await page.goto(`${erp}/services/intake`);
    await page
      .getByLabel("Customer", { exact: true })
      .selectOption({ label: "Synthetic notice customer" });
    await page
      .getByLabel("Service type", { exact: true })
      .selectOption({ label: "Demo service assessment" });
    await page.getByLabel("Item description").fill("Synthetic custody piece");
    await page
      .getByLabel("Condition at intake")
      .fill("Fixture accepted in good condition");
    await page.getByLabel("Work instructions").fill("Synthetic preparation");
    await page
      .getByLabel("Expected collector name")
      .fill("Synthetic collector");
    await page
      .getByRole("button", { name: "Create job and issue receipt" })
      .click();
    await expect(page.getByText(/Intake recorded\./)).toBeVisible();
    await page.goto(`${erp}/inbox`);
    await page.getByRole("link", { name: "Review offline notices" }).click();
    const row = page.getByRole("row").filter({ hasText: "Service received" });
    await expect(row.getByText("Queued", { exact: true })).toBeVisible();

    await page.goto(profile);
    await decide("WITHDRAWN");
    const notice = await db.notification.findFirstOrThrow({
      where: { branchId, template: { code: "SERVICE_RECEIVED" } },
    });
    const event = await db.outboxEvent.findFirstOrThrow({
      where: { type: "NotificationRequested", aggregateId: notice.id },
    });
    await processOfflineNotice(db, event.id);
    await page.goto(`${erp}/inbox/notices`);
    await page.getByLabel("Delivery status").selectOption("SUPPRESSED");
    await page.getByRole("button", { name: "Filter notices" }).click();
    await expect(
      row.getByText("Consent withdrawn", { exact: true }),
    ).toBeVisible();
    await expect(row.getByText("0", { exact: true })).toBeVisible();
    expect(
      await db.offlineNoticeReceipt.findUnique({
        where: { notificationId: notice.id },
      }),
    ).toBeNull();
  } finally {
    if (branchId)
      await db.branch.update({
        where: { id: branchId },
        data: { active: false },
      });
    await db.$disconnect();
  }
});

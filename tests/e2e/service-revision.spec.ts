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

// The staff, workshop and customer each use their own browser session, on the project's own device.
async function session(browser: Browser, mobile: boolean) {
  const context = await browser.newContext(
    mobile ? devices["Pixel 7"] : devices["Desktop Chrome"],
  );
  return { context, page: await context.newPage() };
}

// A fixed-width row of fields on a phone is the usual way this form would break.
async function fitsViewport(page: Page) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
}

async function fillQuote(
  page: Page,
  fields: {
    scope: string;
    line: string;
    price: string;
    due: string;
    deposit?: string;
  },
) {
  await page.getByLabel("Work scope").fill(fields.scope);
  await page.getByLabel("Line description").fill(fields.line);
  await page.getByLabel("Unit price (KES)").fill(fields.price);
  if (fields.deposit)
    await page
      .getByLabel("Agreed deposit (KES, optional)")
      .fill(fields.deposit);
  await page.getByLabel(/Proposed due time/).fill(fields.due);
}

// The value shown against a job-details label such as "Assignment".
const detail = (page: Page, label: string) =>
  page
    .locator("dl > div")
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator("dd");

async function lookup(page: Page, jobNumber: string, code: string) {
  await page.goto(`${shop}/services/status`);
  await page.getByLabel("Job number or job ID from receipt").fill(jobNumber);
  await page.getByLabel("Private service code").fill(code);
  await page.getByRole("button", { name: "Open job card" }).click();
}

test("a custom wig revision changes texture, lace and price, blocks the stale approval, and the customer, staff and workshop then see the same revision", async ({
  page: staff,
  browser,
}, testInfo) => {
  test.setTimeout(480000);
  const mobile = testInfo.project.name === "mobile";
  const tag = `wg${randomInt(100000, 999999)}`;
  const name = `Synthetic wig ${tag}`;
  const contact = phone();
  const original = {
    Style: "Bob",
    "Hair type": "Human hair",
    Length: "14 inches",
    Texture: "Straight",
    Colour: "1B",
    "Cap preference": "Glueless",
    "Lace preference": "HD lace",
  };
  const customer = await session(browser, mobile);
  const workshop = await session(browser, mobile);
  const shopper = customer.page;
  const bench = workshop.page;
  try {
    await test.step("the customer sends a custom wig request with their specification", async () => {
      await shopper.goto(`${shop}/services`);
      await shopper
        .getByLabel("Service", { exact: true })
        .selectOption({ label: "Demo custom wig consultation" });
      await shopper
        .getByLabel("Branch", { exact: true })
        .selectOption({ label: "Demo Nairobi" });
      await shopper
        .getByLabel("What do you have in mind?")
        .fill(`Synthetic custom wig ${tag}`);
      // Choosing the custom service opens the specification; clicking its summary again would close it.
      await expect(shopper.getByLabel("Style", { exact: true })).toBeVisible();
      for (const [label, value] of Object.entries(original))
        await shopper.getByLabel(label, { exact: true }).fill(value);
      await shopper.getByLabel("Full name").fill(name);
      await shopper.getByLabel("Phone number").fill(contact);
      await shopper
        .getByRole("button", { name: "Submit service request" })
        .click();
      await expect(shopper.getByRole("status")).toContainText(
        "Request received",
      );
    });

    let jobId = "",
      jobNumber = "",
      code = "";
    await test.step("staff receive it, see the captured specification and issue the first revision", async () => {
      await signIn(staff, "admin");
      await staff.goto(`${erp}/services`);
      const queue = staff.getByRole("search", {
        name: "Find service requests",
      });
      await queue.getByLabel("Reference, name or phone").fill(tag);
      await queue.getByRole("button", { name: "Apply filters" }).click();
      const request = staff.locator("article").filter({ hasText: name });
      await expect(request).toContainText("Texture: Straight");
      await request.getByRole("link", { name: "Record intake" }).click();
      await expect(staff.getByText("Lace preference: HD lace")).toBeVisible();
      await staff.getByLabel("Item description").fill(`Wig ${tag}`);
      await staff
        .getByLabel("Phone number verified with customer in person")
        .fill(contact);
      await staff.getByLabel("Condition at intake").fill("Made to order");
      await staff
        .getByLabel("Work instructions")
        .fill("Build to the captured specification");
      await staff.getByLabel("Expected collector name").fill(name);
      await staff
        .getByRole("button", { name: "Create job and issue receipt" })
        .click();
      await expect(staff.getByRole("status")).toContainText("Intake recorded");
      const value = (label: string) =>
        staff.getByText(label, { exact: true }).locator("..").locator("dd");
      jobNumber = await value("Job number").innerText();
      jobId = await value("Job ID").innerText();
      await staff.getByText("Reveal private code").click();
      code = await staff.locator(".token").innerText();

      await staff.goto(`${erp}/services/jobs/${jobId}`);
      await staff.getByText("Assign technician", { exact: true }).click();
      await staff
        .getByLabel("Staff member")
        .selectOption({ label: "Demo technician" });
      await staff.getByRole("button", { name: "Save assignment" }).click();
      await expect(
        staff.getByText("Demo technician", { exact: true }).first(),
      ).toBeVisible();
      await staff.getByText("Update work stage", { exact: true }).click();
      await staff.getByLabel("Next status").selectOption("ASSESSMENT");
      await staff.getByRole("button", { name: "Update status" }).click();
      await expect(staff.locator("p.pill").first()).toHaveText("Assessment");

      await staff.getByText("Issue a quote revision").click();
      // The form starts from the captured specification instead of an empty one.
      for (const [label, value] of Object.entries(original))
        await expect(staff.getByLabel(label, { exact: true })).toHaveValue(
          value,
        );
      if (mobile) await fitsViewport(staff);
      await fillQuote(staff, {
        scope: "Custom bob, 14 inches, straight",
        line: "Custom wig",
        price: "100.00",
        due: "2031-03-10T12:00",
      });
      await staff
        .getByRole("button", { name: "Issue quote", exact: true })
        .click();
      await expect(
        staff.getByText("Awaiting customer approval", { exact: true }).first(),
      ).toBeVisible();
    });

    await test.step("the customer opens revision 1 and leaves the page open", async () => {
      await lookup(shopper, jobNumber, code);
      await expect(shopper.getByText(jobNumber, { exact: true })).toBeVisible();
      await expect(
        shopper.getByRole("heading", { name: "Revision 1", exact: true }),
      ).toBeVisible();
      await expect(shopper.getByText("Texture: Straight")).toBeVisible();
      await expect(shopper.getByText(/1 × Custom wig/)).toBeVisible();
      if (mobile) await fitsViewport(shopper);
    });

    await test.step("staff change texture, lace and price; the workshop is told to wait", async () => {
      await staff.goto(`${erp}/services/jobs/${jobId}`);
      await staff.getByText("Issue a quote revision").click();
      // Revision 1 is the starting point: preferences, scope, line and due time are all carried over.
      await expect(staff.getByLabel("Style", { exact: true })).toHaveValue(
        "Bob",
      );
      await expect(staff.getByLabel("Work scope")).toHaveValue(
        "Custom bob, 14 inches, straight",
      );
      await expect(staff.getByLabel("Line description")).toHaveValue(
        "Custom wig",
      );
      await staff.getByLabel("Texture", { exact: true }).fill("Body wave");
      await staff
        .getByLabel("Lace preference", { exact: true })
        .fill("Swiss lace front");
      await staff
        .getByLabel("Work scope")
        .fill("Custom bob, 14 inches, body wave with a lace front");
      await staff.getByLabel("Unit price (KES)").fill("150.00");
      await staff.getByRole("button", { name: "Add another line" }).click();
      await staff
        .getByLabel("Description for line 2")
        .fill("Lace front upgrade");
      await staff.getByLabel("Price for line 2 (KES)").fill("25.50");
      await staff.getByLabel("Agreed deposit (KES, optional)").fill("20");
      await staff.getByLabel(/Proposed due time/).fill("2031-03-14T12:00");
      await staff
        .getByRole("button", { name: "Issue quote", exact: true })
        .click();
      await expect(
        staff.getByRole("heading", { name: "Revision 2", exact: true }),
      ).toBeVisible();
      await expect(
        staff.getByText(
          "Specification changed from revision 1: Texture, Lace preference",
        ),
      ).toBeVisible();
      await expect(
        staff.getByText("KES 175.50", { exact: true }).first(),
      ).toBeVisible();

      await signIn(bench, "technician");
      await bench.goto(`${erp}/work/${jobId}`);
      await expect(
        bench.getByText("No approved revision is current"),
      ).toBeVisible();
      await expect(detail(bench, "Assignment")).toHaveText("Assigned to you");
      await expect(bench.getByRole("main")).not.toContainText("Body wave");
      await expect(bench.getByRole("main")).not.toContainText("Straight");
    });

    await test.step("the stale approval of revision 1 is refused and nothing is approved", async () => {
      await shopper.getByLabel("Your decision").selectOption("APPROVED");
      await shopper.getByLabel(/I have reviewed this revision/).check();
      await shopper.getByRole("button", { name: "Record decision" }).click();
      await expect(shopper.getByRole("main").getByRole("alert")).toContainText(
        "This quote has been revised",
      );
      await expect(
        shopper.getByText("Decision: Approved", { exact: true }),
      ).toHaveCount(0);
      await staff.reload();
      await expect(
        staff.getByText("Awaiting customer approval", { exact: true }).first(),
      ).toBeVisible();
    });

    await test.step("the customer reviews and approves the current revision", async () => {
      await shopper.reload();
      await expect(shopper.getByText("Current quote")).toBeVisible();
      const current = shopper.locator("section").filter({
        has: shopper.getByRole("heading", { name: "Revision 2", exact: true }),
      });
      await expect(current).toHaveCount(1);
      await expect(current).toContainText("Texture: Body wave");
      await expect(current).toContainText("Lace preference: Swiss lace front");
      await expect(current).toContainText("Style: Bob");
      await expect(current).toContainText(
        "Custom bob, 14 inches, body wave with a lace front",
      );
      await expect(current.getByText(/1 × Custom wig/)).toBeVisible();
      await expect(current.getByText(/1 × Lace front upgrade/)).toBeVisible();
      await expect(
        current.locator("dl > div").filter({ hasText: "Total" }).locator("dd"),
      ).toHaveText("KES 175.50");
      await expect(
        current
          .locator("dl > div")
          .filter({ hasText: "Deposit" })
          .locator("dd"),
      ).toHaveText("KES 20.00");
      await expect(current).toContainText(/Proposed completion.*14 Mar 2031/);
      if (mobile) await fitsViewport(shopper);
      await shopper.getByLabel("Your decision").selectOption("APPROVED");
      await shopper.getByLabel(/I have reviewed this revision/).check();
      await shopper.getByRole("button", { name: "Record decision" }).click();
      await expect(
        shopper.getByText("Decision: Approved", { exact: true }),
      ).toBeVisible();
    });

    await test.step("staff and the workshop both show the approved revision", async () => {
      await staff.goto(`${erp}/services/jobs/${jobId}`);
      await expect(
        staff
          .locator("dl > div")
          .filter({ hasText: "Approved total" })
          .locator("dd"),
      ).toHaveText("KES 175.50");
      // The service desk keeps naming the assigned technician.
      await expect(detail(staff, "Assignment")).toHaveText("Demo technician");
      await expect(staff.getByText("Texture: Body wave").first()).toBeVisible();
      await expect(
        staff.getByText("Lace preference: Swiss lace front").first(),
      ).toBeVisible();
      // Revision 1 stays exactly as it was issued.
      await expect(staff.getByText("Texture: Straight")).toHaveCount(1);

      await bench.goto(`${erp}/work/${jobId}`);
      await expect(bench.getByText("Approved work instructions")).toBeVisible();
      await expect(detail(bench, "Assignment")).toHaveText("Assigned to you");
      await expect(
        bench.getByRole("heading", { name: "Revision 2", exact: true }),
      ).toBeVisible();
      await expect(bench.getByText("Texture: Body wave")).toBeVisible();
      await expect(
        bench.getByText("Lace preference: Swiss lace front"),
      ).toBeVisible();
      await expect(
        bench.getByText("Custom bob, 14 inches, body wave with a lace front"),
      ).toBeVisible();
      await expect(bench.getByRole("main")).not.toContainText("Straight");
      await expect(bench.getByRole("main")).not.toContainText("KES");
      if (mobile) await fitsViewport(bench);
    });
  } finally {
    await customer.context.close();
    await workshop.context.close();
  }
});

import { test, expect, type Page } from "@playwright/test";
import { randomInt } from "node:crypto";
import { resolveOfflineIntent } from "../../scripts/offline-provider";
import { takeStaffLoginSlot } from "./staff-login-window";
import { addToCart } from "./cart-steps";

const shop = process.env.STOREFRONT_URL ?? "http://127.0.0.1:3100",
  erp = process.env.ERP_URL ?? "http://127.0.0.1:3101";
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

test("@smoke tagged shopping journey persists the order, attribution and private lookup", async ({
  page,
  browser,
}) => {
  test.setTimeout(240000);
  const tag = `local-${crypto.randomUUID().slice(0, 8)}`;
  const shopperName = `Synthetic shopper ${tag}`;
  const digits = `7${randomInt(10000000, 99999999)}`;
  const canonical = `+254${digits}`;
  const localFormat = `0${digits.slice(0, 3)} ${digits.slice(3, 6)}-${digits.slice(6)}`;
  await page.goto(
    `${shop}/?utm_source=instagram&utm_medium=social&utm_campaign=${tag}`,
  );
  await page.getByRole("link", { name: /Explore the catalogue/ }).click();
  await page
    .getByRole("link")
    .filter({ hasText: "Sample Studio Wig" })
    .first()
    .click();
  await addToCart(page);
  await expect(page.getByRole("link", { name: "Cart, 1 piece" })).toBeVisible();
  await page.getByRole("link", { name: "View cart" }).click();
  await expect(
    page.getByRole("heading", { name: "Your cart", exact: true }),
  ).toBeVisible();
  const startingSubtotal = await page.locator(".order-summary dd").innerText();
  await page.getByLabel("Quantity for SYN-WIG-01").fill("2");
  await page.getByRole("button", { name: "Update quantity" }).click();
  await expect(page.locator(".order-summary dd")).not.toHaveText(
    startingSubtotal,
  );
  await expect(page.getByLabel("Quantity for SYN-WIG-01")).toHaveValue("2");
  await page.getByRole("link", { name: "Continue to checkout" }).click();
  await expect(
    page.getByRole("heading", { name: "Checkout", exact: true }),
  ).toBeVisible();
  const revision = await page.context().newPage();
  try {
    await revision.goto(`${shop}/cart`);
    const previousSubtotal = await revision
      .locator(".order-summary dd")
      .innerText();
    await revision.getByLabel("Quantity for SYN-WIG-01").fill("1");
    await revision.getByRole("button", { name: "Update quantity" }).click();
    await expect(revision.locator(".order-summary dd")).not.toHaveText(
      previousSubtotal,
    );
  } finally {
    await revision.close();
  }
  await page.getByLabel("Full name").fill(shopperName);
  await page.getByLabel("Phone number").fill(localFormat);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Place test order" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    /changed.*review/i,
  );
  await page.getByRole("link", { name: "Review updated cart" }).click();
  await expect(page.getByLabel("Quantity for SYN-WIG-01")).toHaveValue("1");
  await page.getByRole("link", { name: "Continue to checkout" }).click();
  await page.getByLabel("Full name").fill(shopperName);
  await page.getByLabel("Phone number").fill(localFormat);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Place test order" }).click();
  await expect(
    page.getByRole("heading", { name: "Order details" }),
  ).toBeVisible();
  const reference = await page
    .getByRole("heading", { name: /^HI-/ })
    .innerText();
  await expect(
    page.getByText("Pending payment", { exact: true }).first(),
  ).toBeVisible();
  await expect(page.getByText(/Stock hold ends/)).toContainText("Nairobi");
  await page.getByRole("button", { name: "Initiate test payment" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Test payment initiated",
  );
  await resolveOfflineIntent("test", reference, "FAILED");
  await page.getByRole("link", { name: "Refresh status" }).click();
  await expect(page.getByText("Failed", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Initiate test payment" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Test payment initiated",
  );
  await resolveOfflineIntent("test", reference, "SUCCEEDED");
  await page.getByRole("link", { name: "Refresh status" }).click();
  await expect(page.getByText("Confirmed", { exact: true })).toBeVisible();
  await expect(page.getByText("Succeeded", { exact: true })).toBeVisible();
  const unrelated = await browser.newPage();
  try {
    await unrelated.goto(`${shop}/track`);
    await unrelated.getByLabel("Order reference").fill(reference);
    await unrelated
      .getByLabel("Private access code")
      .fill("wrong-private-code");
    await unrelated.getByRole("button", { name: "Look up order" }).click();
    await expect(unrelated.getByRole("main").getByRole("alert")).toBeVisible();
    await expect(
      unrelated.getByRole("heading", { name: reference }),
    ).toHaveCount(0);
  } finally {
    await unrelated.close();
  }
  await signIn(page);
  if (test.info().project.name === "mobile") {
    const sources = page.getByRole("region", {
      name: "Order sources and campaigns",
    });
    await expect(
      sources.getByRole("rowheader", { name: "Shop landing" }).first(),
    ).toBeVisible();
    const layout = await sources.evaluate((region) => {
      const rows = Array.from(region.querySelectorAll("tbody tr"));
      return {
        fits: region.scrollWidth <= region.clientWidth,
        intact: rows.every((row) =>
          Array.from(row.querySelectorAll("td"))
            .slice(0, 2)
            .every((cell) => {
              const range = document.createRange();
              range.selectNodeContents(cell.lastChild!);
              return (
                new Set([...range.getClientRects()].map((r) => r.top)).size ===
                1
              );
            }),
        ),
      };
    });
    expect(layout).toEqual({ fits: true, intact: true });
  }
  await page.getByRole("link", { name: "Orders", exact: true }).click();
  await page.getByRole("link", { name: reference }).click();
  await expect(page.getByText(tag, { exact: true })).toBeVisible();
  await expect(page.getByText("instagram", { exact: true })).toBeVisible();
  await expect(
    page.getByText("Succeeded", { exact: true }).first(),
  ).toBeVisible();
  for (const stage of ["Processing", "Ready for pickup", "Completed"]) {
    await expect(
      page.getByText(`Next action: ${stage}`, { exact: true }),
    ).toBeVisible();
    await page.getByLabel("I confirm the status change.").check();
    await page.getByRole("button", { name: "Update order" }).click();
    await expect(
      page.locator("strong").filter({ hasText: new RegExp(`^${stage}$`) }),
    ).toBeVisible();
  }
  await page.goto(`${shop}/track`);
  await expect(page.getByText("Completed", { exact: true })).toBeVisible();
  await expect(page.getByText("Succeeded", { exact: true })).toBeVisible();
  await expect(page.getByText(/Stock hold ends/)).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "Order progress" }).getByRole("listitem"),
  ).toHaveCount(5);
  await page.goto(`${erp}/customers`);
  await page
    .getByText("Verify an existing customer for this branch", { exact: true })
    .click();
  await page.getByLabel("Verified customer name").fill(shopperName);
  await page.getByLabel("Verified phone number").fill(canonical);
  await page
    .getByLabel(/Verification evidence/)
    .fill("Synthetic in-person pilot verification.");
  await page.getByLabel(/I verified the customer in person/).check();
  await page.getByRole("button", { name: "Link verified profile" }).click();
  await expect(
    page.getByRole("heading", { name: shopperName, level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: reference })).toHaveCount(1);
  await page.getByRole("link", { name: reference }).click();
  await page.getByText("Request a test refund", { exact: true }).click();
  await page.getByLabel("Refund amount").fill("1.00");
  await page
    .getByLabel("Reason for refund")
    .fill("Synthetic partial adjustment");
  await page.getByLabel(/I confirm this simulated refund/).check();
  await page.getByRole("button", { name: "Submit for approval" }).click();
  await expect(
    page.getByText("Synthetic partial adjustment", { exact: true }),
  ).toBeVisible();
  const approval = await browser.newPage();
  try {
    await signIn(approval, "manager");
    await approval.goto(page.url());
    await approval.getByLabel("Refund decision").selectOption("APPROVED");
    await approval
      .getByLabel("Decision reason")
      .fill("Checked the original synthetic tender");
    await approval.getByLabel(/I have reviewed the original tender/).check();
    await approval.getByRole("button", { name: "Record decision" }).click();
    await expect(
      approval.getByText("Partially refunded", { exact: true }),
    ).toBeVisible();
  } finally {
    await approval.close();
  }
  await page.goto(`${shop}/track`);
  const total = (label: string) =>
    page
      .locator("dl > div")
      .filter({ has: page.getByText(label, { exact: true }) })
      .locator("dd");
  await expect(total("Refunded")).toHaveText("KES 1.00");
  await expect(total("Balance due")).toHaveText("KES 0.00");
  await expect(
    page.getByText("Partially refunded", { exact: true }),
  ).toBeVisible();
});

test("staff creates a priced variant, receives stock, records a partial sale and archives it", async ({
  page,
}) => {
  test.setTimeout(180000);
  const key = crypto.randomUUID().slice(0, 8),
    name = `Synthetic test piece ${key}`,
    sku = `E2E-${key}`,
    slug = `synthetic-piece-${key}`;
  await signIn(page);
  await page.goto(`${erp}/catalogue/new`);
  await page.getByLabel("Product name", { exact: true }).fill(name);
  await page.getByLabel("URL slug").fill(slug);
  await page
    .getByLabel("Description", { exact: true })
    .fill("Synthetic browser test item.");
  await page.getByLabel("Product category").selectOption({ label: "Wigs" });
  await page.getByLabel("SKU", { exact: true }).fill(sku);
  await page.getByLabel("Retail price", { exact: true }).fill("60.00");
  await page
    .getByLabel("Attributes (one Name: value per line)")
    .fill("Texture: Test");
  await page.getByRole("button", { name: "Create product" }).click();
  await page.getByLabel("Search catalogue").fill(name);
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await page.getByRole("link", { name, exact: true }).click();
  await expect(page).toHaveURL(/\/catalogue\/[a-f0-9-]{36}$/);
  await expect(
    page.getByRole("heading", { name, exact: true, level: 1 }),
  ).toBeVisible();
  const productUrl = page.url();
  await page.goto(`${shop}/shop/${slug}`);
  await expect(
    page.getByRole("heading", { name: "Page not found" }),
  ).toBeVisible();
  await page.goto(productUrl);
  await page.getByLabel("Published in the storefront").check();
  await page.getByRole("button", { name: "Save product" }).click();
  await expect(page).toHaveURL(/\/catalogue$/);
  await page.goto(`${erp}/inventory`);
  await page.getByText("Adjust stock", { exact: true }).click();
  const adjust = page
    .locator("details")
    .filter({ has: page.getByText("Adjust stock", { exact: true }) });
  await adjust
    .getByLabel("Variant", { exact: true })
    .selectOption({ label: `${name} · ${sku}` });
  await adjust
    .getByLabel("Location", { exact: true })
    .selectOption({ label: "Demo shop" });
  await adjust.getByLabel("Quantity change (positive or negative)").fill("3");
  await adjust
    .getByLabel("Reason", { exact: true })
    .fill(`Synthetic stock verification ${key}`);
  await adjust.getByRole("button", { name: "Record adjustment" }).click();
  await expect(
    page.getByText(`Synthetic stock verification ${key}`, { exact: true }),
  ).toBeVisible();
  await page.goto(`${shop}/shop/${slug}`);
  await expect(page.getByText("3 available", { exact: true })).toBeVisible();
  await page.goto(`${erp}/pos`);
  await page
    .getByLabel("Product option")
    .selectOption({ label: `${name} · ${sku}` });
  await page.getByLabel("Stock location").selectOption({ label: "Demo shop" });
  await page.getByLabel("Cash tender amount (KES)").fill("20.00");
  await page.getByLabel(/I confirm the selected stock/).check();
  await page.getByRole("button", { name: "Record sale" }).click();
  await expect(page.getByRole("heading", { name: /^HI-/ })).toBeVisible();
  await expect(page.getByText("Partially paid", { exact: true })).toBeVisible();
  await page.getByLabel("Additional cash tender").fill("40.00");
  await page.getByLabel("I confirm this test cash tender.").check();
  await page.getByRole("button", { name: "Record payment" }).click();
  await expect(
    page.getByText("Succeeded", { exact: true }).first(),
  ).toBeVisible();
  await page.goto(productUrl);
  await page.getByText("Archive product", { exact: true }).click();
  await page.getByLabel(/I confirm this product should be archived/).check();
  await page.getByRole("button", { name: "Confirm archive" }).click();
  await expect(page).toHaveURL(/\/catalogue$/);
  await page.goto(`${shop}/shop/${slug}`);
  await expect(
    page.getByRole("heading", { name: "Page not found" }),
  ).toBeVisible();
});

test("a private service request goes through approval, technician QC, settlement and verified handover", async ({
  page,
}) => {
  test.setTimeout(240000);
  const name = `Synthetic service ${crypto.randomUUID().slice(0, 8)}`;
  const phone = `+2547${randomInt(10000000, 99999999)}`;
  await page.goto(`${shop}/services`);
  await page
    .getByLabel("Service", { exact: true })
    .selectOption({ label: "Demo service assessment" });
  await page.getByLabel("What do you have in mind?").fill(name);
  await page
    .getByLabel("Branch", { exact: true })
    .selectOption({ label: "Demo Nairobi" });
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Phone number").fill(phone);
  await page.getByRole("button", { name: "Submit service request" }).click();
  await expect(page.getByRole("status")).toContainText("Request received");
  await signIn(page);
  await page.goto(`${erp}/services`);
  await page
    .locator("article")
    .filter({ hasText: name })
    .getByRole("link", { name: "Record intake" })
    .click();
  await page.getByLabel("Item description").fill(name);
  await page
    .getByLabel("Phone number verified with customer in person")
    .fill(phone);
  await page
    .getByLabel("Condition at intake")
    .fill("Synthetic inspection item intact");
  await page.getByLabel("Work instructions").fill("Assess the synthetic piece");
  await page.getByLabel("Expected collector name").fill(name);
  await page
    .getByRole("button", { name: "Create job and issue receipt" })
    .click();
  await expect(page.getByRole("status")).toContainText("Intake recorded");
  const jobId = await page
    .getByText("Job ID", { exact: true })
    .locator("..")
    .locator("dd")
    .innerText();
  await page.getByText("Reveal private code").click();
  const code = await page.locator(".token").innerText();
  await page.goto(`${erp}/services/jobs/${jobId}`);
  await page.getByText("Assign technician", { exact: true }).click();
  await page
    .getByLabel("Staff member")
    .selectOption({ label: "Demo technician" });
  await page.getByRole("button", { name: "Save assignment" }).click();
  await expect(
    page.getByText("Demo technician", { exact: true }).first(),
  ).toBeVisible();
  await page.getByText("Update work stage", { exact: true }).click();
  await page.getByLabel("Next status").selectOption("ASSESSMENT");
  await page.getByRole("button", { name: "Update status" }).click();
  await page.getByText("Issue a quote revision").click();
  await page.getByLabel("Work scope").fill("Synthetic assessment");
  await page.getByLabel("Line description").fill("Synthetic labour");
  await page.getByLabel("Unit price (KES)").fill("10.00");
  await page.getByRole("button", { name: "Issue quote", exact: true }).click();
  await expect(
    page.getByText("Awaiting customer approval", { exact: true }).first(),
  ).toBeVisible();
  await page.goto(`${shop}/services/status`);
  await page.getByLabel("Job ID from receipt").fill(jobId);
  await page.getByLabel("Private service code").fill("wrong-code");
  await page.getByRole("button", { name: "Open job card" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toBeVisible();
  await page.getByLabel("Job ID from receipt").fill(jobId);
  await page.getByLabel("Private service code").fill(code);
  await page.getByRole("button", { name: "Open job card" }).click();
  await page.getByLabel("Your decision").selectOption("APPROVED");
  await page.getByLabel(/I have reviewed this revision/).check();
  await page.getByRole("button", { name: "Record decision" }).click();
  await expect(
    page.getByText("Decision: Approved", { exact: true }),
  ).toBeVisible();
  await signIn(page, "technician");
  await page.goto(`${erp}/work/${jobId}`);
  await page.getByText("Update work stage", { exact: true }).click();
  await page.getByLabel("Next status").selectOption("IN_PROGRESS");
  await page.getByRole("button", { name: "Update status" }).click();
  await expect(
    page.locator(".pill").filter({ hasText: "In progress" }),
  ).toBeVisible();
  await page.getByText("Issue materials", { exact: true }).click();
  await page
    .getByLabel("Material and stock location")
    .selectOption({ label: "SYN-WIG-01 · Demo shop" });
  await page.getByLabel("Units used").fill("1");
  await page.getByLabel("Issue reference").fill(`E2E-${jobId}`);
  await page.getByRole("button", { name: "Post material movement" }).click();
  await expect(
    page.getByText("Materials issued", { exact: true }),
  ).toBeVisible();
  if (!(await page.getByLabel("Next status").isVisible()))
    await page.getByText("Update work stage", { exact: true }).click();
  await page.getByLabel("Next status").selectOption("QUALITY_CHECK");
  await page.getByRole("button", { name: "Update status" }).click();
  await page.getByText("Record quality check", { exact: true }).click();
  await page.getByLabel("Outcome").selectOption("PASS");
  await page
    .getByLabel("Inspection notes")
    .fill("Synthetic item checked against the approved scope.");
  await page.getByRole("button", { name: "Record check" }).click();
  await expect(
    page.locator(".pill").filter({ hasText: "Ready for collection" }),
  ).toBeVisible();
  await signIn(page);
  await page.goto(`${erp}/services/jobs/${jobId}`);
  await page
    .getByText("Record test settlement", { exact: true })
    .first()
    .click();
  await page.getByLabel("Amount (KES)").fill("10.00");
  await page.getByLabel("Payment reference").fill(`E2E-${jobId}`);
  await page.getByLabel("I confirm this simulated offline settlement.").check();
  await page.getByRole("button", { name: "Record test settlement" }).click();
  await expect(
    page.locator("dl > div").filter({ hasText: "Recorded payments" }),
  ).toContainText("KES 10");
  await page.getByText("Verify and hand over").click();
  await page.getByLabel("Verified collector name").fill(name);
  await page.getByLabel("Customer’s private receipt code").fill(code);
  await page
    .getByLabel("Collector acknowledgement")
    .fill("Synthetic collection acknowledged in person.");
  await page.getByLabel("I verified the collector in person.").check();
  await page.getByRole("button", { name: "Complete handover" }).click();
  await expect(
    page.locator(".pill").filter({ hasText: "Completed" }),
  ).toBeVisible();
});

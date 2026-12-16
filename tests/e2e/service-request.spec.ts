import { expect, test, type Locator, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { randomInt, randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { assertTestEnvironment } from "../../scripts/test-environment";

const shop = process.env.STOREFRONT_URL ?? "http://127.0.0.1:3100";

// Requests are created only through the storefront; the database is read to count them.
async function requestsTagged(tag: string) {
  assertTestEnvironment(process.env);
  const db = new PrismaClient();
  try {
    return await db.serviceRequest.findMany({
      where: { description: { contains: tag } },
      orderBy: { createdAt: "asc" },
      select: {
        reference: true,
        phone: true,
        specification: true,
        serviceType: { select: { name: true } },
      },
    });
  } finally {
    await db.$disconnect();
  }
}
const requestKey = (page: Page) =>
  page.locator('input[name="requestKey"]').inputValue();
const submit = (page: Page) =>
  page.getByRole("button", { name: "Submit service request" });
const service = (page: Page) => page.getByLabel("Service", { exact: true });
const branch = (page: Page) => page.getByLabel("Branch", { exact: true });
// The receipt is for the pilot rehearsal: a test-only record, a REQ reference, and no real-world follow-up.
async function expectPilotReceipt(received: Locator, reference: string) {
  await expect(received.locator("strong")).toHaveCount(1);
  await expect(received).toContainText(
    "recorded in the pilot only. It does not make a real booking, dispatch anything or send a message to a branch",
  );
  await expect(received).toContainText("pilot intake rehearsal");
  await expect(received).toContainText(
    "a request reference, not a job number or private service code",
  );
  await expect(received).not.toContainText("contact or visit the branch");
  await expect(received).not.toContainText(/JOB-/);
  expect(reference).toMatch(/^REQ-/);
}
async function noAxeViolations(page: Page) {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
}
async function evidence(page: Page, name: string) {
  await test.info().attach(name, {
    body: await page.screenshot({ fullPage: true }),
    contentType: "image/png",
  });
}

test("@a11y a rejected custom wig request keeps every entry and is corrected from linked, focused errors", async ({
  page,
}) => {
  test.setTimeout(120000);
  const tag = `svc-${randomUUID().slice(0, 8)}`,
    description = `Synthetic custom unit ${tag}`,
    name = `Synthetic requester ${tag}`,
    local = `07${randomInt(10000000, 99999999)}`;
  await page.goto(`${shop}/services`);
  const key = await requestKey(page);
  // Before any input the page says the details are fictional and the request is test-only. The note is
  // plain content ahead of the first field, so it never competes with the form's own status or alerts.
  const pilot = page.locator("#service-pilot-notice");
  await expect(pilot).toContainText("use fictional details only");
  await expect(pilot).toContainText("recorded in the pilot only");
  await expect(pilot).toContainText(
    "does not make a real booking, dispatch anything or send a message to a branch",
  );
  expect(
    await page.evaluate(() => {
      const note = document.getElementById("service-pilot-notice"),
        first = document.getElementById("service-type");
      return !!(
        note &&
        first &&
        note.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING
      );
    }),
  ).toBe(true);
  expect(
    await pilot.evaluate(
      (n) =>
        n.querySelectorAll("[role]").length + (n.hasAttribute("role") ? 1 : 0),
    ),
  ).toBe(0);
  await expect(page.getByLabel("Full name")).toHaveAccessibleDescription(
    /fictional name/,
  );
  await expect(page.getByLabel("Phone number")).toHaveAccessibleDescription(
    /fictional Kenyan mobile number/,
  );
  await expect(
    page.getByLabel("What do you have in mind?"),
  ).toHaveAccessibleDescription(/Leave out real personal details/);
  await service(page).selectOption({ label: "Demo custom wig consultation" });
  const style = page.getByLabel("Style", { exact: true }),
    length = page.getByLabel("Length", { exact: true }),
    phone = page.getByLabel("Phone number");
  // A custom service opens its specification; the preferences stay empty on purpose.
  await expect(style).toBeVisible();
  await branch(page).selectOption({ label: "Demo Nairobi" });
  await page.getByLabel("What do you have in mind?").fill(description);
  await page.getByLabel("Full name").fill(name);
  await phone.fill("12345");
  await submit(page).click();

  const summary = page.getByRole("main").getByRole("alert");
  await expect(summary).toContainText("Nothing has been sent yet");
  await expect(summary).toBeFocused();
  await expect(summary.getByRole("link")).toHaveText([
    /at least one preference/,
    /valid Kenyan mobile number/,
  ]);
  await expect(service(page).locator("option:checked")).toHaveText(
    "Demo custom wig consultation",
  );
  await expect(branch(page).locator("option:checked")).toHaveText(
    "Demo Nairobi",
  );
  await expect(page.getByLabel("What do you have in mind?")).toHaveValue(
    description,
  );
  await expect(page.getByLabel("Full name")).toHaveValue(name);
  await expect(phone).toHaveValue("12345");
  await expect(phone).toHaveAttribute("aria-invalid", "true");
  await expect(phone).toHaveAccessibleDescription(/valid Kenyan mobile/);
  await expect(style).toBeVisible();
  await expect(style).toHaveAttribute("aria-invalid", "true");
  await expect(style).toHaveAccessibleDescription(
    /such as style, length or texture/,
  );
  expect(await requestKey(page)).toBe(key);
  expect(await requestsTagged(tag)).toEqual([]);
  // The notice stays put while the form reports errors, and focus is still on the error summary.
  await expect(pilot).toBeVisible();
  await expect(summary).toBeFocused();
  await noAxeViolations(page);
  await evidence(page, "service-request-errors");

  // Keyboard: the first summary link moves focus to the specification.
  await page.keyboard.press("Tab");
  await expect(summary.getByRole("link").first()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(style).toBeFocused();
  await page.keyboard.type("Body wave");
  await length.fill("18 in");
  await submit(page).click();
  await expect(summary.getByRole("link")).toHaveText([
    /valid Kenyan mobile number/,
  ]);
  await expect(summary).toBeFocused();
  await expect(style).toHaveValue("Body wave");
  await expect(length).toHaveValue("18 in");
  await expect(style).not.toHaveAttribute("aria-invalid", "true");
  await expect(service(page).locator("option:checked")).toHaveText(
    "Demo custom wig consultation",
  );
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(phone).toBeFocused();
  await phone.fill(local);
  expect(await requestKey(page)).toBe(key);
  await submit(page).click();

  const received = page.getByRole("status");
  await expect(received).toContainText("Request received");
  await expect(received).toBeFocused();
  const reference = await received.locator("strong").innerText();
  expect(reference).toMatch(/^REQ-[0-9A-F]{16}$/);
  await expectPilotReceipt(received, reference);
  await expect(pilot).toBeVisible();
  await expect(received).toBeFocused();
  expect(await requestsTagged(tag)).toEqual([
    {
      reference,
      phone: `+254${local.slice(1)}`,
      specification: { style: "Body wave", length: "18 in" },
      serviceType: { name: "Demo custom wig consultation" },
    },
  ]);
  await noAxeViolations(page);
});

test("a repeated submit stays one request, and only a deliberate new request gets a fresh key", async ({
  page,
}) => {
  test.setTimeout(120000);
  const tag = `svc-${randomUUID().slice(0, 8)}`,
    phone = `+2547${randomInt(10000000, 99999999)}`;
  const fill = async () => {
    await service(page).selectOption({ label: "Demo service assessment" });
    await branch(page).selectOption({ label: "Demo Nairobi" });
    await page
      .getByLabel("What do you have in mind?")
      .fill(`Synthetic repair ${tag}`);
    await page.getByLabel("Full name").fill(`Synthetic requester ${tag}`);
    await page.getByLabel("Phone number").fill(phone);
  };
  const actions: string[] = [];
  // Counts completed server action round trips, each after its API call returned.
  page.on("requestfinished", (r) => {
    if (r.method() === "POST" && r.headers()["next-action"])
      actions.push(r.url());
  });
  await page.goto(`${shop}/services`);
  const firstKey = await requestKey(page);
  await fill();
  // Two submissions of the same form, as from a double tap, carry the same key.
  await page
    .locator("form")
    .filter({ has: submit(page) })
    .evaluate((form: HTMLFormElement) => {
      form.requestSubmit();
      form.requestSubmit();
    });
  const received = page.getByRole("status");
  await expect(received).toContainText("Request received");
  await expect.poll(() => actions.length).toBe(2);
  expect(await requestsTagged(tag)).toHaveLength(1);
  const [first] = await requestsTagged(tag);
  await expect(received.locator("strong")).toHaveText(first!.reference);
  await expectPilotReceipt(received, first!.reference);
  await expect(submit(page)).toHaveCount(0);

  await page.getByRole("button", { name: "Start a new request" }).click();
  await expect(service(page)).toBeFocused();
  await expect(page.getByText(first!.reference, { exact: true })).toBeVisible();
  await expect(
    page.getByText("Pilot test request recorded from this page"),
  ).toBeVisible();
  await expect(page.locator("#service-pilot-notice")).toBeVisible();
  await expect(page.getByLabel("What do you have in mind?")).toHaveValue("");
  const secondKey = await requestKey(page);
  expect(secondKey).not.toBe(firstKey);
  await fill();
  await submit(page).click();
  await expect(received).toContainText("Request received");
  const references = (await requestsTagged(tag)).map((r) => r.reference);
  expect(references).toHaveLength(2);
  expect(references[0]).toBe(first!.reference);
  await expect(received.locator("strong")).toHaveText(references[1]!);
  await expect(page.getByText(references[0]!, { exact: true })).toBeVisible();
  await noAxeViolations(page);
});

test("the pilot note before the form leads to a guide that explains test requests and the REQ reference", async ({
  page,
}) => {
  await page.goto(`${shop}/services`);
  const main = page.getByRole("main");
  await main
    .locator("#service-pilot-notice")
    .getByRole("link", { name: "Pilot data, returns & terms" })
    .click();
  await expect(page).toHaveURL(/\/guide#pilot$/);
  const pilot = page.locator("section#pilot");
  await expect(
    pilot.getByRole("heading", {
      name: "What does a pilot service request do?",
    }),
  ).toBeVisible();
  await expect(pilot).toContainText("recorded in the pilot only");
  await expect(pilot).toContainText(
    "does not make a real booking, dispatch anything or send a message to a branch",
  );
  await expect(pilot).toContainText("Its reference starts REQ-");
  await expect(pilot).toContainText(
    "A job number (JOB-…) and private service code",
  );
  await expect(pilot).toContainText(
    "Use fictional names, phone numbers and delivery addresses",
  );

  // The services page keeps a request reference apart from the receipt that opens Service updates.
  await page.goto(`${shop}/services`);
  await expect(main.locator("aside")).toContainText(
    "A request reference (REQ-…) is not a job number",
  );
});

test("the chosen need, form service and guidance stay in step, and repeating a need keeps the entries", async ({
  page,
}) => {
  await page.setViewportSize({ width: 929, height: 917 });
  await page.goto(`${shop}/services`);
  const main = page.getByRole("main");
  const custom = main.getByRole("link", { name: /Order a custom wig/ });
  await expect(custom).toHaveAttribute("href", "/services?need=custom#request");
  await custom.click();
  await expect(page).toHaveURL(/\/services\?need=custom#request$/);
  await expect(custom).toHaveAttribute("aria-current", "true");
  const service = page.getByLabel("Service", { exact: true });
  await expect(service.locator("option:checked")).toHaveText(
    "Demo custom wig consultation",
  );
  // A custom service opens the specification without another click.
  await expect(page.getByLabel("Style", { exact: true })).toBeVisible();
  const guide = main.locator(".request-guide");
  const line = guide.locator(".request-chosen");
  await expect(line).toContainText("Order a custom wig");
  await expect(
    guide.getByRole("heading", {
      name: "What to tell the team: Order a custom wig",
    }),
  ).toBeVisible();
  await expect(guide).toContainText("custom wig specification below");

  // Choosing a service the need doesn't request clears the need everywhere.
  await service.selectOption({ label: "Demo service assessment" });
  await expect(custom).not.toHaveAttribute("aria-current");
  await expect(line).toHaveCount(0);
  await expect(
    guide.getByRole("heading", { name: "What to tell the team", exact: true }),
  ).toBeVisible();
  await expect(guide).toContainText(
    "Showing general guidance for Demo service assessment.",
  );
  await expect(guide).not.toContainText("custom wig specification below");
  await expect(page).not.toHaveURL(/need=/);
  await expect(page.locator("#service-type-hint")).not.toBeEmpty();
  // The specification opened for the custom service closes again while it is untouched.
  const style = page.getByLabel("Style", { exact: true });
  await expect(style).toBeHidden();
  await expect(
    main.getByText("Custom wig specification", { exact: true }),
  ).toBeVisible();

  // Picking the same need again reselects its service and brings the form back, keeping entries.
  const note = page.getByLabel("What do you have in mind?");
  await note.fill("Synthetic note kept across need changes");
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.locator("#request")).not.toBeInViewport();
  await custom.click();
  await expect(service.locator("option:checked")).toHaveText(
    "Demo custom wig consultation",
  );
  await expect(custom).toHaveAttribute("aria-current", "true");
  await expect(line).toContainText("Order a custom wig");
  await expect(page).toHaveURL(/\/services\?need=custom#request$/);
  await expect(page.locator("#request")).toBeInViewport();
  await expect(service).toBeFocused();
  await expect(note).toHaveValue("Synthetic note kept across need changes");
  await expect(style).toBeVisible();

  // An entry keeps the specification open, with its value, when another service is chosen.
  await style.fill("Synthetic style kept");
  await service.selectOption({ label: "Demo service assessment" });
  await expect(style).toBeVisible();
  await expect(style).toHaveValue("Synthetic style kept");
  await custom.click();
  await expect(service.locator("option:checked")).toHaveText(
    "Demo custom wig consultation",
  );

  // Clearing the choice keeps the selected service but drops the need-specific checklist.
  await line.getByRole("link", { name: "Clear choice" }).click();
  await expect(custom).not.toHaveAttribute("aria-current");
  await expect(service.locator("option:checked")).toHaveText(
    "Demo custom wig consultation",
  );
  await expect(page).not.toHaveURL(/need=/);
  await expect(note).toHaveValue("Synthetic note kept across need changes");

  // The private status route stays one step away from the guide.
  await main.getByRole("link", { name: "Check a job" }).click();
  await expect(page).toHaveURL(/\/services\/status$/);
});

test("on a phone, leaving the custom deep link for another need closes the empty specification", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${shop}/services?need=custom#request`);
  const main = page.getByRole("main");
  const service = page.getByLabel("Service", { exact: true });
  const style = page.getByLabel("Style", { exact: true });
  await expect(style).toBeVisible();
  await main.getByRole("link", { name: /Refresh a piece you own/ }).click();
  await expect(service.locator("option:checked")).toHaveText(
    "Demo service assessment",
  );
  await expect(style).toBeHidden();
  await expect(page.getByLabel("Full name")).toBeAttached();
  await main.getByRole("link", { name: /Order a custom wig/ }).click();
  await expect(style).toBeVisible();
});

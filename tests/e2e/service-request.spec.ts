import { expect, test, type Page } from "@playwright/test";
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
  await expect(submit(page)).toHaveCount(0);

  await page.getByRole("button", { name: "Start a new request" }).click();
  await expect(service(page)).toBeFocused();
  await expect(page.getByText(first!.reference, { exact: true })).toBeVisible();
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

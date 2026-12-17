import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { PrismaClient } from "@prisma/client";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { hashPassword } from "../../apps/api/src/auth/password";
import { capabilityHash } from "../../apps/api/src/commerce/rules";
import { resolveOfflineIntent } from "../../scripts/offline-provider";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { addAndOpenCart } from "./cart-steps";

const shop = process.env.STOREFRONT_URL ?? "http://127.0.0.1:3100";
const initiate = (page: Page) =>
  page.getByRole("button", { name: "Initiate test payment" });
const guidance = (page: Page, text: RegExp) =>
  page.getByRole("main").getByText(text);
const paymentRow = (page: Page) =>
  page
    .locator("dl > div")
    .filter({ has: page.getByText("Payment", { exact: true }) })
    .locator("dd");
// The link reloads the page; callers assert text that only the reloaded state shows.
const refresh = (page: Page) =>
  page.getByRole("link", { name: "Refresh status" }).click();
const startPrompts = (page: Page) =>
  page
    .getByRole("main")
    .getByText(
      /Initiate the test payment once|You can initiate it again|^Next: Initiate/,
    );
async function noAxeViolations(page: Page) {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
}
async function lookUp(page: Page, orderNumber: string, code: string) {
  await page.goto(`${shop}/track`);
  await page.getByLabel("Order reference").fill(orderNumber);
  await page.getByLabel("Private access code").fill(code);
  await page.getByRole("button", { name: "Look up order" }).click();
  await expect(page.getByRole("heading", { name: orderNumber })).toBeVisible();
}
const storedPayment = (orderNumber: string) =>
  withDb((db) =>
    db.order.findUniqueOrThrow({
      where: { orderNumber },
      select: {
        status: true,
        paymentStatus: true,
        payments: { select: { attempts: { select: { status: true } } } },
      },
    }),
  );
async function withDb<T>(work: (db: PrismaClient) => Promise<T>) {
  assertTestEnvironment(process.env);
  const db = new PrismaClient();
  try {
    return await work(db);
  } finally {
    await db.$disconnect();
  }
}

type Seeded = "open" | "ended" | "unresolved" | "cancelled";
// Disposable order without stock holds. A lapsed one stays as seeded because
// Playwright runs no expiry worker; an open one holds for 15 more minutes.
async function seededOrder(kind: Seeded) {
  assertTestEnvironment(process.env);
  const db = new PrismaClient();
  try {
    const { id: locationId, branchId } = await db.location.findUniqueOrThrow({
      where: { code: process.env.PILOT_LOCATION_CODE || "NBO-SHOP" },
    });
    const suffix = randomUUID().replaceAll("-", "").slice(0, 24);
    const orderNumber = `HI-${suffix}`,
      code = randomBytes(32).toString("base64url"),
      amount = "41.25",
      currency = "KES",
      placed = new Date(Date.now() - 1_800_000),
      expiresAt = new Date(Date.now() + (kind === "open" ? 900_000 : -600_000));
    await db.order.create({
      data: {
        orderNumber,
        locationId,
        branchId,
        channel: "ONLINE",
        currency,
        status: kind === "cancelled" ? "CANCELLED" : "PENDING_PAYMENT",
        paymentStatus:
          kind === "unresolved"
            ? "PENDING"
            : kind === "cancelled"
              ? "CANCELLED"
              : "UNPAID",
        subtotal: amount,
        total: amount,
        contactName: "Synthetic payment recovery",
        lookupTokenHash: capabilityHash(code),
        expiresAt,
        fulfilment: { create: { method: "PICKUP" } },
        history: {
          create:
            kind === "cancelled"
              ? [
                  { toStatus: "PENDING_PAYMENT", createdAt: placed },
                  {
                    fromStatus: "PENDING_PAYMENT",
                    toStatus: "CANCELLED",
                    reason: "Reservation expired",
                    createdAt: expiresAt,
                  },
                ]
              : [{ toStatus: "PENDING_PAYMENT", createdAt: placed }],
        },
        ...(kind === "unresolved"
          ? {
              payments: {
                create: {
                  method: "TEST",
                  status: "PENDING",
                  currency,
                  amount,
                  attempts: {
                    create: {
                      provider: "test",
                      providerReference: `test-${suffix}`,
                    },
                  },
                },
              },
            }
          : {}),
      },
    });
    return { orderNumber, code };
  } finally {
    await db.$disconnect();
  }
}

test("test payment is offered only when it can start, never while pending, and a failure can be retried", async ({
  page,
}) => {
  test.setTimeout(180000);
  assertTestEnvironment(process.env);
  const shopper = `Synthetic recovery ${randomUUID()}`;
  await page.goto(`${shop}/shop/sample-yaki-bundle`);
  await addAndOpenCart(page);
  await expect(page.getByLabel("Quantity for SYN-BND-01")).toHaveValue("1");
  await page.getByRole("link", { name: "Continue to checkout" }).click();
  await page.getByLabel("Full name").fill(shopper);
  await page
    .getByLabel("Phone number")
    .fill(`+2547${randomInt(10000000, 99999999)}`);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Place test order" }).click();
  await expect(
    page.getByRole("heading", { name: "Order details" }),
  ).toBeVisible();
  const reference = await page
    .getByRole("heading", { name: /^HI-/ })
    .innerText();

  await expect(paymentRow(page)).toHaveText("Unpaid");
  await expect(
    guidance(page, /Initiate the test payment once while your stock is held/),
  ).toBeVisible();
  await expect(startPrompts(page)).toHaveCount(2);
  await initiate(page).click();
  const sent = page.getByRole("status");
  await expect(sent).toContainText("Test payment initiated");
  await expect(sent).toContainText(/don.t initiate it again/);
  await expect(sent).toBeFocused();
  await expect(initiate(page)).toHaveCount(0);
  // The response is the only guidance until refresh: no start note or "Next: Initiate" remains.
  await expect(startPrompts(page)).toHaveCount(0);

  await refresh(page);
  await expect(
    guidance(page, /A test payment is pending\. Don.t initiate it again/),
  ).toBeVisible();
  await expect(paymentRow(page)).toHaveText("Pending");
  await expect(initiate(page)).toHaveCount(0);
  await expect(startPrompts(page)).toHaveCount(0);

  await resolveOfflineIntent("test", reference, "FAILED");
  await refresh(page);
  await expect(
    guidance(page, /last test payment didn.t go through/),
  ).toBeVisible();
  await expect(paymentRow(page)).toHaveText("Failed");
  await expect(startPrompts(page)).toHaveCount(2);
  await noAxeViolations(page);
  // Hold the retry request in flight to show the prompts are withdrawn while it is pending.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(`${shop}/track`, async (route) => {
    if (route.request().method() === "POST") await held;
    await route.continue();
  });
  await initiate(page).click();
  await expect(
    page.getByRole("button", { name: "Please wait…" }),
  ).toBeDisabled();
  await expect(startPrompts(page)).toHaveCount(0);
  release();
  await expect(page.getByRole("status")).toContainText(
    "Test payment initiated",
  );
  await page.unroute(`${shop}/track`);
  await expect(initiate(page)).toHaveCount(0);
  await expect(startPrompts(page)).toHaveCount(0);

  await refresh(page);
  await expect(guidance(page, /A test payment is pending/)).toBeVisible();
  await expect(initiate(page)).toHaveCount(0);
  await resolveOfflineIntent("test", reference, "SUCCEEDED");
  await refresh(page);
  await expect(paymentRow(page)).toHaveText("Succeeded");
  await expect(initiate(page)).toHaveCount(0);
  await expect(guidance(page, /test payment is pending/)).toHaveCount(0);

  const db = new PrismaClient();
  try {
    const attempts = await db.paymentAttempt.findMany({
      where: {
        payment: { order: { orderNumber: reference, contactName: shopper } },
      },
      orderBy: { createdAt: "asc" },
      select: { status: true },
    });
    expect(attempts.map((a) => a.status)).toEqual(["FAILED", "SUCCEEDED"]);
  } finally {
    await db.$disconnect();
  }
});

test("a lapsed, unresolved or cancelled order offers no payment action, even before the expiry worker runs", async ({
  page,
}) => {
  test.setTimeout(120000);
  const cases = [
    {
      kind: "ended",
      note: /stock hold has ended, so this order can no longer be paid/,
      payment: "Unpaid",
    },
    {
      kind: "unresolved",
      note: /hold ended while the test payment was still pending\. Don.t initiate it again/,
      payment: "Pending",
    },
    {
      kind: "cancelled",
      note: /order is cancelled and can no longer be paid/,
      payment: "Cancelled",
    },
  ] as const;
  const seeded: string[] = [];
  for (const c of cases) {
    const { orderNumber, code } = await seededOrder(c.kind);
    seeded.push(orderNumber);
    await lookUp(page, orderNumber, code);
    await expect(guidance(page, c.note)).toBeVisible();
    await expect(paymentRow(page)).toHaveText(c.payment);
    await expect(initiate(page)).toHaveCount(0);
    await expect(startPrompts(page)).toHaveCount(0);
    if (c.kind === "cancelled")
      await expect(page.getByText(/Stock hold/)).toHaveCount(0);
    else {
      await expect(page.getByText(/Stock hold ended/)).toContainText("Nairobi");
      await expect(page.getByText(/Stock hold ends/)).toHaveCount(0);
    }
    if (c.kind === "unresolved") await noAxeViolations(page);
    await page
      .getByRole("button", { name: "Close order on this device" })
      .click();
    await expect(page.getByLabel("Order reference")).toBeVisible();
  }

  // Viewing never started, resolved or cancelled anything.
  const db = new PrismaClient();
  try {
    const orders = await db.order.findMany({
      where: { orderNumber: { in: seeded } },
      select: {
        orderNumber: true,
        status: true,
        paymentStatus: true,
        payments: { select: { attempts: { select: { status: true } } } },
      },
    });
    expect(
      seeded.map((n) => {
        const o = orders.find((x) => x.orderNumber === n)!;
        return [
          o.status,
          o.paymentStatus,
          o.payments.flatMap((p) => p.attempts.map((a) => a.status)),
        ];
      }),
    ).toEqual([
      ["PENDING_PAYMENT", "UNPAID", []],
      ["PENDING_PAYMENT", "PENDING", ["PENDING"]],
      ["CANCELLED", "CANCELLED", []],
    ]);
  } finally {
    await db.$disconnect();
  }
});

test("a signed-out tab cannot pay or close the same reference deliberately reopened as a guest", async ({
  page,
}) => {
  test.setTimeout(120000);
  const { orderNumber, code } = await seededOrder("open");
  const phone = `+2547${randomInt(10000000, 99999999)}`;
  const password = randomUUID();
  await withDb(async (db) =>
    db.customer.create({
      data: {
        name: "Synthetic tracking buyer",
        phone,
        passwordHash: await hashPassword(password),
      },
      select: { id: true },
    }),
  );
  await page.goto(`${shop}/account`);
  await page.getByLabel("Phone number").fill(phone);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(
    page.getByRole("heading", { name: "Your account" }),
  ).toBeVisible();
  await lookUp(page, orderNumber, code);
  const guest = await page.context().newPage();
  const close = (tab: Page) =>
    tab.getByRole("button", { name: "Close order on this device" });
  try {
    await guest.goto(`${shop}/account`);
    await guest
      .getByRole("button", { name: "Sign out of customer account" })
      .click();
    await expect(
      guest.getByRole("heading", { name: "Test account sign-in" }),
    ).toBeVisible();
    await lookUp(guest, orderNumber, code);
    await initiate(page).click();
    const alerts = page.getByRole("main").getByRole("alert");
    await expect(alerts).toContainText(/no test payment was started/i);
    await close(page).click();
    await expect(
      alerts.filter({ hasText: /no order was closed/i }),
    ).toBeVisible();
    expect((await storedPayment(orderNumber)).payments).toEqual([]);
    await guest.reload();
    await expect(
      guest.getByRole("heading", { name: orderNumber }),
    ).toBeVisible();
    await initiate(guest).click();
    await expect(guest.getByRole("status")).toContainText(
      "Test payment initiated",
    );
    expect((await storedPayment(orderNumber)).payments).toEqual([
      { attempts: [{ status: "PENDING" }] },
    ]);
    await close(guest).click();
    await expect(guest.getByLabel("Order reference")).toHaveValue("");
  } finally {
    await guest.close();
  }
});

test("a page left open past its stock hold stops offering payment, without waiting in real time", async ({
  page,
}) => {
  test.setTimeout(120000);
  const { orderNumber, code } = await seededOrder("open");
  // Only the browser clock is controlled. The server and API keep real time and recheck every hold.
  await page.clock.install();
  await lookUp(page, orderNumber, code);
  await expect(paymentRow(page)).toHaveText("Unpaid");
  await expect(initiate(page)).toBeEnabled();
  await expect(startPrompts(page)).toHaveCount(2);
  await expect(page.getByText(/Stock hold ends/)).toContainText("Nairobi");

  await page.clock.fastForward("16:00");
  await expect(initiate(page)).toHaveCount(0);
  await expect(startPrompts(page)).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText(
    /stock hold has ended, so this order can no longer be paid/,
  );
  await expect(page.getByText(/Stock hold ended/)).toContainText("Nairobi");
  await expect(page.getByText(/Stock hold ends/)).toHaveCount(0);
  await noAxeViolations(page);
  expect(await storedPayment(orderNumber)).toEqual({
    status: "PENDING_PAYMENT",
    paymentStatus: "UNPAID",
    payments: [],
  });
});

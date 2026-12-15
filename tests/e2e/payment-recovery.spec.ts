import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { PrismaClient } from "@prisma/client";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { capabilityHash } from "../../apps/api/src/commerce/rules";
import { resolveOfflineIntent } from "../../scripts/offline-provider";
import { assertTestEnvironment } from "../../scripts/test-environment";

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
async function noAxeViolations(page: Page) {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
}

type Lapsed = "ended" | "unresolved" | "cancelled";
// Disposable order whose stock hold already lapsed. Playwright runs no expiry
// worker, so the order stays as seeded; nothing waits for or moves a clock.
async function lapsedOrder(kind: Lapsed) {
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
      expiresAt = new Date(Date.now() - 600_000);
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
  await page.getByRole("button", { name: "Add to bag" }).click();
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
  await initiate(page).click();
  const sent = page.getByRole("status");
  await expect(sent).toContainText("Test payment initiated");
  await expect(sent).toContainText(/don.t initiate it again/);
  await expect(sent).toBeFocused();
  await expect(initiate(page)).toHaveCount(0);

  await refresh(page);
  await expect(
    guidance(page, /A test payment is pending\. Don.t initiate it again/),
  ).toBeVisible();
  await expect(paymentRow(page)).toHaveText("Pending");
  await expect(initiate(page)).toHaveCount(0);

  await resolveOfflineIntent("test", reference, "FAILED");
  await refresh(page);
  await expect(
    guidance(page, /last test payment didn.t go through/),
  ).toBeVisible();
  await expect(paymentRow(page)).toHaveText("Failed");
  await noAxeViolations(page);
  await initiate(page).click();
  await expect(page.getByRole("status")).toContainText(
    "Test payment initiated",
  );
  await expect(initiate(page)).toHaveCount(0);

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
    const { orderNumber, code } = await lapsedOrder(c.kind);
    seeded.push(orderNumber);
    await page.goto(`${shop}/track`);
    await page.getByLabel("Order reference").fill(orderNumber);
    await page.getByLabel("Private access code").fill(code);
    await page.getByRole("button", { name: "Look up order" }).click();
    await expect(
      page.getByRole("heading", { name: orderNumber }),
    ).toBeVisible();
    await expect(guidance(page, c.note)).toBeVisible();
    await expect(paymentRow(page)).toHaveText(c.payment);
    await expect(initiate(page)).toHaveCount(0);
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

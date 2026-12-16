import { expect, test, type Page } from "@playwright/test";
import { Prisma, PrismaClient } from "@prisma/client";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { text } from "node:stream/consumers";
import { hashPassword } from "../../apps/api/src/auth/password";
import { postMovement } from "../../apps/api/src/inventory/ledger";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { takeStaffLoginSlot } from "./staff-login-window";

const erp = process.env.ERP_URL ?? "http://127.0.0.1:3101";
const from = "2024-02-28",
  to = "2024-02-29";
const period = `from=${from}&to=${to}`;
const salesColumns = [
  "Channel",
  "Orders",
  "Gross",
  "Paid",
  "Refunded",
  "Net sales",
  "Collected",
  "Balance",
  "Exceptions",
];

// Rendered layout: every label, count, amount and fallback in the table occupies one line; only the labelled region scrolls.
async function expectLegibleTable(
  page: Page,
  name: string,
  columns: string[],
  values: string[],
) {
  const region = page.getByRole("region", { name });
  await expect(region.getByRole("columnheader")).toHaveText(columns);
  const cells = await region.evaluate((el) =>
    [...el.querySelectorAll("th, td")].map((cell) => {
      const range = document.createRange();
      range.selectNodeContents(cell);
      const tops = new Set(
        [...range.getClientRects()].map((r) => Math.round(r.top)),
      );
      return [cell.textContent ?? "", tops.size] as [string, number];
    }),
  );
  expect(cells.map(([text]) => text)).toEqual(expect.arrayContaining(values));
  expect(cells, `each ${name} cell on a single line`).toEqual(
    cells.map(([text]) => [text, 1]),
  );
  expect(
    await page.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
    "no page-wide horizontal scroll",
  ).toBeLessThanOrEqual(0);
}

async function signIn(page: Page, email: string, password: string) {
  await page.goto(`${erp}/login`);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await takeStaffLoginSlot();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
}

async function branchSales(db: PrismaClient, branchId: string) {
  const locationId = randomUUID(),
    managerId = randomUUID(),
    approverId = randomUUID(),
    cashierId = randomUUID();
  const manager = `manager-${branchId}@example.invalid`,
    cashier = `cashier-${branchId}@example.invalid`,
    password = randomBytes(24).toString("base64url");
  const passwordHash = await hashPassword(password);
  const { id: variantId, sku } = await db.productVariant.findUniqueOrThrow({
    where: { sku: "SYN-WIG-01" },
  });
  await db.$transaction(
    async (tx) => {
      await tx.branch.create({
        data: {
          id: branchId,
          name: "Synthetic reports",
          code: branchId,
          organisation: { connect: { code: "HHC" } },
          locations: {
            create: {
              id: locationId,
              name: "Report counter",
              code: locationId,
            },
          },
          users: {
            create: [
              { id: managerId, email: manager, role: "manager" },
              {
                id: approverId,
                email: `approver-${branchId}@example.invalid`,
                role: "manager",
              },
              { id: cashierId, email: cashier, role: "cashier" },
            ].map(({ role, ...user }) => ({
              ...user,
              name: `Synthetic ${role}`,
              passwordHash,
              roles: { create: { role: { connect: { code: role } } } },
            })),
          },
        },
      });
      const buyer = await tx.customer.create({
        data: {
          name: "Private synthetic buyer",
          phone: `+999${randomInt(100000000, 999999999)}`,
          branches: { create: { branchId } },
        },
      });
      // Include the first and last milliseconds of the period and exclude their neighbours.
      const sales = [
        ["2024-02-27T20:59:59.999Z", "POS", "7.00", "7.00"],
        ["2024-02-27T21:00:00.000Z", "POS", "79.50", "20.25"],
        ["2024-02-28T15:00:00.000Z", "TRADE", "50.25", "50.25", "7.25"],
        ["2024-02-29T20:59:59.999Z", "POS", "15.75", "15.75"],
        ["2024-02-29T21:00:00.000Z", "POS", "8.00", "8.00"],
      ] as const;
      const stock = { variantId, locationId, unitCost: "11.15" };
      await postMovement(tx, {
        ...stock,
        type: "OPENING",
        quantityDelta: sales.length,
        reason: "Synthetic opening stock",
        referenceId: randomUUID(),
      });
      for (const [when, channel, total, paid, refunded] of sales) {
        const createdAt = new Date(when),
          actorId = channel === "TRADE" ? managerId : cashierId,
          currency = "KES";
        const order = await tx.order.create({
          data: {
            orderNumber: `HI-${randomUUID().replaceAll("-", "").slice(0, 24)}`,
            customerId: buyer.id,
            contactName: buyer.name,
            contactPhone: buyer.phone,
            actorId,
            branchId,
            locationId,
            channel,
            currency,
            createdAt,
            subtotal: total,
            total,
            paid,
            refunded,
            status: paid === total ? "COMPLETED" : "CONFIRMED",
            paymentStatus: refunded
              ? "PARTIALLY_REFUNDED"
              : paid === total
                ? "SUCCEEDED"
                : "PARTIALLY_PAID",
            items: {
              create: {
                variantId,
                sku,
                quantity: 1,
                unitPrice: total,
                lineTotal: total,
              },
            },
            payments: {
              create: {
                currency,
                createdAt,
                actorId,
                method: "CASH",
                amount: paid,
                captured: paid,
                refunded,
                status: refunded ? "PARTIALLY_REFUNDED" : "SUCCEEDED",
                refunds: refunded
                  ? {
                      create: {
                        amount: refunded,
                        currency,
                        reason: "Private synthetic adjustment",
                        requestedBy: managerId,
                        decidedBy: approverId,
                        decidedAt: new Date(),
                        status: "APPROVED",
                      },
                    }
                  : undefined,
              },
            },
          },
        });
        await postMovement(tx, {
          ...stock,
          type: "SALE",
          quantityDelta: -1,
          actorId,
          reason: "Synthetic counter sale",
          referenceId: order.id,
        });
      }
    },
    { timeout: 30_000 },
  );
  return { manager, cashier, password };
}

test("manager reconciles the Nairobi sales CSV with branch tenders without exporting restricted details", async ({
  page,
}) => {
  test.setTimeout(180_000);
  assertTestEnvironment(process.env);
  const db = new PrismaClient();
  const branchId = randomUUID();
  const downloadUrl = `${erp}/reports/export?${period}`;
  try {
    const { manager, cashier, password } = await branchSales(db, branchId);
    const orders = await db.order.findMany({
      where: {
        branchId,
        createdAt: {
          gte: new Date("2024-02-27T21:00:00Z"),
          lt: new Date("2024-02-29T21:00:00Z"),
        },
      },
      include: {
        payments: { include: { refunds: { where: { status: "APPROVED" } } } },
      },
    });
    expect(orders).toHaveLength(3);
    expect((await page.request.get(downloadUrl)).status()).toBe(401);
    await signIn(page, manager, password);
    await page.getByRole("link", { name: "Reports", exact: true }).click();
    await page.getByLabel("From (Nairobi, inclusive)").fill(from);
    await page.getByLabel("To (Nairobi, inclusive)").fill(to);
    await page.getByLabel("Include restricted cost and margin").check();
    await page.getByRole("button", { name: "View report" }).click();
    await expect(
      page.getByText(`From ${from} through ${to} (Nairobi, inclusive)`),
    ).toBeVisible();
    await expect(page.locator("tbody tr")).toHaveCount(2);
    const csv = [
      "currency,channel,orderCount,gross,paid,refunded,net,collected,balance,reconciliationExceptions",
    ];
    for (const channel of ["POS", "TRADE"]) {
      const sales = orders.filter((o) => o.channel === channel);
      const tenders = sales.flatMap((o) => o.payments);
      const gross = Prisma.Decimal.sum(0, ...sales.map((o) => o.total));
      const paid = Prisma.Decimal.sum(0, ...tenders.map((p) => p.captured));
      const refunded = Prisma.Decimal.sum(
        0,
        ...tenders.flatMap((p) => p.refunds.map((r) => r.amount)),
      );
      const amounts = [
        gross,
        paid,
        refunded,
        gross.minus(refunded),
        paid.minus(refunded),
        gross.minus(paid),
      ].map((value) => value.toFixed(2));
      const row = page.getByRole("row").filter({
        has: page.getByRole("rowheader", {
          name: channel === "POS" ? "Pos" : "Trade",
        }),
      });
      await expect(row.getByRole("cell")).toHaveText([
        String(sales.length),
        ...amounts.map((v) => `KES ${v}`),
        "0",
        ...(channel === "POS"
          ? ["KES 22.30", "KES 72.95"]
          : ["Not available", "Not available"]),
      ]);
      csv.push(["KES", channel, sales.length, ...amounts, 0].join(","));
    }
    await expectLegibleTable(
      page,
      "Sales by channel",
      [...salesColumns, "Cost", "Margin"],
      ["Pos", "Trade", "Not available"],
    );
    // Keyboard users reach the populated results straight after the form and can bring every column into view.
    const results = page.getByRole("region", { name: "Sales by channel" });
    await page.getByRole("button", { name: "View report" }).focus();
    await page.keyboard.press("Tab");
    await expect(results).toBeFocused();
    expect(
      await results.evaluate(
        (el) =>
          el.matches(":focus-visible") &&
          getComputedStyle(el).outlineStyle !== "none" &&
          parseFloat(getComputedStyle(el).outlineWidth) > 0,
      ),
      "visible focus on the report results",
    ).toBe(true);
    const lastColumn = results.getByRole("columnheader", { name: "Margin" });
    if (test.info().project.name === "mobile") {
      expect(
        await results.evaluate((el) => el.scrollWidth - el.clientWidth),
        "a phone shows the results in a horizontal scroller",
      ).toBeGreaterThan(0);
      await expect(lastColumn).not.toBeInViewport();
    }
    for (let presses = 0; presses < 60; presses++) {
      if (
        await results.evaluate(
          (el) => el.scrollLeft + el.clientWidth >= el.scrollWidth - 1,
        )
      )
        break;
      await page.keyboard.press("ArrowRight");
    }
    await expect(results).toBeFocused();
    await expect(lastColumn).toBeInViewport({ ratio: 0.9 });
    const link = page.getByRole("link", {
      name: "Download sales CSV (no cost data)",
    });
    await expect(link).toHaveAttribute("href", `/reports/export?${period}`);
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      link.click(),
    ]);
    expect(file.suggestedFilename()).toBe("sales-report.csv");
    // Exact header and rows exclude cost, margin, customer data and private references.
    expect(await text(await file.createReadStream())).toBe(
      csv.join("\r\n") + "\r\n",
    );

    // Without the restricted option the same labels stay legible and no cost columns appear.
    await page.goto(`${erp}/reports?${period}`);
    await expect(page.locator("tbody tr")).toHaveCount(2);
    const trend = page.getByRole("slider", {
      name: "Inspect daily sales in KES",
    });
    await trend.focus();
    await trend.press("Home");
    await expect(trend).toHaveAttribute(
      "aria-valuetext",
      "28 Feb 2024: gross sales 129.75, net collected 63.25, gap 66.50",
    );
    await trend.press("ArrowRight");
    await expect(trend).toHaveAttribute(
      "aria-valuetext",
      "29 Feb 2024: gross sales 15.75, net collected 15.75, gap 0.00",
    );
    await page
      .getByRole("button", { name: "Daily sales figures in KES" })
      .click();
    const days = page.getByRole("region", { name: "Daily figures in KES" });
    await expect(days).toContainText("129.75");
    await expect(days).toContainText("63.25");
    await expectLegibleTable(page, "Sales by channel", salesColumns, [
      "Pos",
      "Trade",
    ]);
    // The branch's cash closing for the first business day uses the tender date, not the later refund approval.
    await page.goto(`${erp}/reports/payments?date=${from}`);
    const closing = page.getByRole("region", {
      name: "Closing by method and currency",
    });
    await expect(
      closing
        .getByRole("row")
        .filter({ has: page.getByRole("rowheader", { name: "Cash / KES" }) })
        .getByRole("cell"),
    ).toHaveText(["2", "KES 70.50", "0", "KES 0.00", "KES 70.50"]);
    await expectLegibleTable(
      page,
      "Closing by method and currency",
      [
        "Method",
        "Payments",
        "Captured",
        "Approved refunds",
        "Refunded",
        "Net collected",
      ],
      ["Cash / KES"],
    );

    const invalid = "from=2024-02-30&to=2024-03-05";
    await page.goto(`${erp}/reports?${invalid}`);
    await expect(page.getByRole("main").getByRole("alert")).toContainText(
      "Select a valid date range",
    );
    await expect(link).toHaveCount(0);
    expect(
      (await page.request.get(`${erp}/reports/export?${invalid}`)).status(),
    ).toBe(400);
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await signIn(page, cashier, password);
    await expect(
      page.getByRole("link", { name: "Open point of sale" }),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Sales reports" })).toHaveCount(
      0,
    );
    await expect(
      page.getByRole("link", { name: "Download sales CSV (no cost data)" }),
    ).toHaveCount(0);
    await page.goto(`${erp}/reports?${period}`);
    await expect(page).toHaveURL(`${erp}/restricted`);
    expect((await page.request.get(downloadUrl)).status()).toBe(403);
  } finally {
    try {
      await db.branch.updateMany({
        where: { id: branchId },
        data: { active: false },
      });
    } finally {
      await db.$disconnect();
    }
  }
});

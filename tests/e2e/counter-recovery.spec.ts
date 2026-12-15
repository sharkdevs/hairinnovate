import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { hashPassword } from "../../apps/api/src/auth/password";
import { postMovement } from "../../apps/api/src/inventory/ledger";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { takeStaffLoginSlot } from "./staff-login-window";

const erp = process.env.ERP_URL ?? "http://127.0.0.1:3101";

async function withDb<T>(work: (db: PrismaClient) => Promise<T>) {
  assertTestEnvironment(process.env);
  const db = new PrismaClient();
  try {
    return await work(db);
  } finally {
    await db.$disconnect();
  }
}

// An isolated branch with one counter, manager and buyer, and one priced option with five units there,
// so the branch's Orders list and the option's ledger show only this journey.
async function fixture() {
  const key = randomUUID().slice(0, 8);
  const email = `register-recovery-${key}@example.invalid`,
    password = randomBytes(24).toString("base64url");
  const passwordHash = await hashPassword(password);
  return withDb((db) =>
    db.$transaction(
      async (tx) => {
        const { id: categoryId } = await tx.category.findUniqueOrThrow({
          where: { slug: "wigs" },
        });
        const { id: branchId, locations } = await tx.branch.create({
          data: {
            name: `Synthetic register recovery ${key}`,
            code: `REC-${key}`,
            organisation: { connect: { code: "HHC" } },
            locations: {
              create: {
                name: `Recovery counter ${key}`,
                code: `REC-COUNTER-${key}`,
              },
            },
            users: {
              create: {
                email,
                name: "Synthetic recovery manager",
                passwordHash,
                roles: { create: { role: { connect: { code: "manager" } } } },
              },
            },
          },
          select: { id: true, locations: { select: { id: true, name: true } } },
        });
        const location = locations[0]!;
        const { id: buyerId } = await tx.customer.create({
          data: {
            name: `Synthetic recovery buyer ${key}`,
            phone: `+999${randomInt(100000000, 999999999)}`,
            branches: { create: { branchId } },
          },
          select: { id: true },
        });
        const sku = `SYN-RECOVER-${key}`;
        const { id: productId, variants } = await tx.product.create({
          data: {
            categoryId,
            slug: `sample-recovery-${key}`,
            name: `Synthetic register recovery ${key}`,
            description: "Isolated browser fixture.",
            published: true,
            variants: {
              create: [
                {
                  sku,
                  attributes: { Texture: "Wave", Length: "14 in" },
                  price: "50.25",
                },
              ],
            },
          },
          select: { id: true, variants: { select: { id: true } } },
        });
        const variantId = variants[0]!.id;
        await postMovement(tx, {
          locationId: location.id,
          variantId,
          quantityDelta: 5,
          type: "OPENING",
          referenceId: variantId,
          reason: "Synthetic register recovery fixture",
        });
        return {
          email,
          password,
          location,
          buyerId,
          productId,
          sku,
          variantId,
        };
      },
      { timeout: 30000 },
    ),
  );
}
type Fixture = Awaited<ReturnType<typeof fixture>>;

// Every order ever recorded for the fixture's option, with its tenders and receipt.
const salesOf = (f: Fixture) =>
  withDb((db) =>
    db.order.findMany({
      where: { items: { some: { variantId: f.variantId } } },
      select: {
        id: true,
        orderNumber: true,
        status: true,
        total: true,
        discountReason: true,
        receipt: { select: { receiptNumber: true } },
        payments: { select: { method: true, status: true, amount: true } },
      },
    }),
  );

/**
 * A real lost reply with the browser and its session untouched: the disposable database holds this
 * option's stock row, so the sale waits inside its transaction until the register's 12 s API bound
 * reports an unknown outcome; the row is then released and the sale commits unheard.
 */
async function loseConfirmation(f: Fixture, attempt: () => Promise<void>) {
  let release!: () => void, held!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  const locked = new Promise<void>((resolve) => (held = resolve));
  const holding = withDb((db) =>
    db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT 1 FROM "InventoryBalance" WHERE "variantId" = ${f.variantId}::uuid AND "locationId" = ${f.location.id}::uuid FOR UPDATE`;
        held();
        await released;
      },
      { maxWait: 5000, timeout: 60000 },
    ),
  );
  await Promise.race([locked, holding]);
  try {
    await attempt();
  } finally {
    release();
    await holding;
  }
  await expect
    .poll(async () => (await salesOf(f)).length, { timeout: 30000 })
    .toBe(1);
}

const amount = (page: Page, label: string) =>
  page
    .locator("dl > div")
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator("dd");

test("a lost register confirmation is found in Orders; a changed retry is refused and the exact retry opens the original sale", async ({
  page,
}) => {
  test.setTimeout(180000);
  const f = await fixture();
  let orders: Page | undefined;
  try {
    await page.goto(`${erp}/login`);
    await page.getByLabel("Email address").fill(f.email);
    await page.getByLabel("Password", { exact: true }).fill(f.password);
    await takeStaffLoginSlot();
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(
      page.getByRole("heading", { name: "Dashboard" }),
    ).toBeVisible();

    await page.goto(`${erp}/pos?q=${f.sku}`);
    const location = page.getByLabel("Stock location"),
      option = page.getByLabel("Product option"),
      quantity = page.getByLabel("Quantity", { exact: true }),
      buyer = page.getByLabel("Customer (leave blank for guest)"),
      discount = page.getByLabel("Discount amount (KES)"),
      reason = page.getByLabel("Discount reason"),
      tender = page.getByLabel("Cash tender amount (KES)"),
      confirm = page.getByLabel(/I confirm the selected stock/),
      record = page.getByRole("button", { name: "Record sale" }),
      alert = page.getByRole("main").getByRole("alert");
    await location.selectOption({ label: f.location.name });
    await option.selectOption(f.variantId);
    await quantity.fill("2");
    await buyer.selectOption(f.buyerId);
    await page.getByText("Apply a discount", { exact: true }).click();
    await discount.fill("3.25");
    await reason.fill("Synthetic recovery approval");
    await tender.fill("97.25");
    await expect(amount(page, "Total due")).toHaveText("KES 97.25");
    await expect(amount(page, "Balance after tender")).toHaveText("KES 0.00");
    await confirm.check();

    await loseConfirmation(f, async () => {
      await record.click();
      await expect(alert).toContainText(
        "The register could not confirm this sale",
        { timeout: 30000 },
      );
    });
    await expect(alert).toContainText(
      "Do not take or record the payment again",
    );
    await expect(alert).toContainText(
      "Keep this register open and check Orders",
    );
    await expect(alert).not.toContainText("Sale not recorded");

    // The same form keeps its key and every entered detail; only the confirmation must be given again.
    await expect(page).toHaveURL(`${erp}/pos?q=${f.sku}`);
    for (const [field, value] of [
      [location, f.location.id],
      [option, f.variantId],
      [quantity, "2"],
      [buyer, f.buyerId],
      [discount, "3.25"],
      [reason, "Synthetic recovery approval"],
      [tender, "97.25"],
    ] as const)
      await expect(field).toHaveValue(value);
    await expect(location.locator("option:checked")).toHaveText(
      f.location.name,
    );
    await expect(confirm).not.toBeChecked();
    await expect(confirm).toBeEnabled();
    await record.click();
    // Unticked, the required confirmation stops the browser from sending this attempt.
    expect(
      await confirm.evaluate(
        (e) => (e as HTMLInputElement).validity.valueMissing,
      ),
    ).toBe(true);
    await expect(page).toHaveURL(`${erp}/pos?q=${f.sku}`);
    await expect(alert).toContainText(
      "The register could not confirm this sale",
    );

    // Orders, opened in another tab, already lists the committed sale and its original receipt.
    const [sale] = await salesOf(f);
    const receiptNumber = sale!.receipt!.receiptNumber;
    orders = await page.context().newPage();
    await orders.goto(`${erp}/orders`);
    const row = orders.getByRole("row").filter({ hasText: sale!.orderNumber });
    await expect(row).toContainText(receiptNumber);
    await expect(orders.getByRole("row")).toHaveCount(2);
    await row.getByRole("link", { name: sale!.orderNumber }).click();
    await expect(
      orders.getByRole("heading", { name: sale!.orderNumber }),
    ).toBeVisible();
    await expect(orders.locator(".page-heading")).toContainText(
      `Receipt ${receiptNumber}`,
    );
    await orders.close();
    orders = undefined;

    // Back in the original register, changed details under its key record nothing more.
    await page.bringToFront();
    await tender.fill("90.00");
    await expect(amount(page, "Balance after tender")).toHaveText("KES 7.25");
    await confirm.check();
    await record.click();
    await expect(alert).toContainText(
      "Sale already recorded from this register form",
    );
    await expect(alert).toContainText(
      "Do not take or record the payment again",
    );
    await expect(confirm).not.toBeChecked();
    expect(await salesOf(f)).toHaveLength(1);

    // The exact original details open that sale and its receipt instead of recording another.
    await tender.fill("97.25");
    await expect(amount(page, "Balance after tender")).toHaveText("KES 0.00");
    await confirm.check();
    await record.click();
    await expect(page).toHaveURL(`${erp}/orders/${sale!.id}`);
    await expect(
      page.getByRole("heading", { name: sale!.orderNumber }),
    ).toBeVisible();
    await expect(page.locator(".page-heading")).toContainText(
      `Receipt ${receiptNumber}`,
    );
    await expect(amount(page, "Total")).toHaveText("KES 97.25");
    await expect(amount(page, "Paid")).toHaveText("KES 97.25");
    await page.getByRole("link", { name: "View receipt" }).click();
    const receipt = page.getByRole("article", { name: "Customer receipt" });
    await expect(receipt).toContainText(receiptNumber);
    await expect(receipt).toContainText(sale!.orderNumber);

    // One sale, one cash tender, one receipt and one stock deduction.
    const sales = await salesOf(f);
    expect(sales).toHaveLength(1);
    expect(sales[0]).toMatchObject({
      id: sale!.id,
      status: "COMPLETED",
      discountReason: "Synthetic recovery approval",
      receipt: { receiptNumber },
    });
    expect(sales[0]!.total.toFixed(2)).toBe("97.25");
    expect(
      sales[0]!.payments.map((p) => [p.method, p.status, p.amount.toFixed(2)]),
    ).toEqual([["CASH", "SUCCEEDED", "97.25"]]);
    const { movements, balance } = await withDb(async (db) => ({
      movements: await db.inventoryMovement.findMany({
        where: { variantId: f.variantId },
        orderBy: { createdAt: "asc" },
        select: { type: true, quantityDelta: true, referenceId: true },
      }),
      balance: await db.inventoryBalance.findUniqueOrThrow({
        where: {
          variantId_locationId: {
            variantId: f.variantId,
            locationId: f.location.id,
          },
        },
        select: { onHand: true },
      }),
    }));
    expect(movements).toEqual([
      { type: "OPENING", quantityDelta: 5, referenceId: f.variantId },
      { type: "SALE", quantityDelta: -2, referenceId: sale!.id },
    ]);
    expect(balance.onHand).toBe(3);
  } finally {
    await orders?.close();
    await withDb((db) =>
      db.product.update({
        where: { id: f.productId },
        data: { published: false, archived: true },
      }),
    );
  }
});

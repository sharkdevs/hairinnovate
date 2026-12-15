import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomBytes, randomUUID } from "node:crypto";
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

// An isolated branch with one counter shared by two cashiers, and one priced option with five units
// there, so its orders, payments and ledger show only this journey.
async function fixture() {
  const key = randomUUID().slice(0, 8);
  const password = randomBytes(24).toString("base64url");
  const passwordHash = await hashPassword(password);
  const cashier = (shift: "a" | "b") => ({
    email: `register-shift-${shift}-${key}@example.invalid`,
    name: `Synthetic shift cashier ${shift.toUpperCase()}`,
    passwordHash,
    roles: { create: { role: { connect: { code: "cashier" } } } },
  });
  return withDb((db) =>
    db.$transaction(
      async (tx) => {
        const { id: categoryId } = await tx.category.findUniqueOrThrow({
          where: { slug: "wigs" },
        });
        const { locations, users } = await tx.branch.create({
          data: {
            name: `Synthetic register shift ${key}`,
            code: `SHIFT-${key}`,
            organisation: { connect: { code: "HHC" } },
            locations: {
              create: {
                name: `Shift counter ${key}`,
                code: `SHIFT-COUNTER-${key}`,
              },
            },
            users: { create: [cashier("a"), cashier("b")] },
          },
          select: {
            locations: { select: { id: true, name: true } },
            users: { select: { id: true, email: true } },
          },
        });
        const location = locations[0]!;
        const staff = (shift: "a" | "b") =>
          users.find((u) => u.email === cashier(shift).email)!;
        const sku = `SYN-SHIFT-${key}`;
        const { id: productId, variants } = await tx.product.create({
          data: {
            categoryId,
            slug: `sample-shift-${key}`,
            name: `Synthetic register shift ${key}`,
            description: "Isolated browser fixture.",
            published: true,
            variants: {
              create: [
                {
                  sku,
                  attributes: { Texture: "Wave", Length: "14 in" },
                  price: "40.00",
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
          reason: "Synthetic register shift fixture",
        });
        return {
          password,
          a: staff("a"),
          b: staff("b"),
          location,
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

// Every sale of the fixture's option with who recorded it and each payment, plus its ledger and stock.
const recorded = (f: Fixture) =>
  withDb(async (db) => {
    const who = (id: string | null) =>
      id === f.a.id ? "A" : id === f.b.id ? "B" : "other";
    const [orders, movements, balance] = await Promise.all([
      db.order.findMany({
        where: { items: { some: { variantId: f.variantId } } },
        orderBy: { createdAt: "asc" },
        select: {
          actorId: true,
          payments: {
            orderBy: { createdAt: "asc" },
            select: { actorId: true, captured: true },
          },
        },
      }),
      db.inventoryMovement.findMany({
        where: { variantId: f.variantId },
        orderBy: { createdAt: "asc" },
        select: { type: true, quantityDelta: true },
      }),
      db.inventoryBalance.findUniqueOrThrow({
        where: {
          variantId_locationId: {
            variantId: f.variantId,
            locationId: f.location.id,
          },
        },
        select: { onHand: true },
      }),
    ]);
    return {
      sales: orders.map((o) => ({
        by: who(o.actorId),
        payments: o.payments.map(
          (p) => `${who(p.actorId)} ${p.captured.toFixed(2)}`,
        ),
      })),
      movements: movements.map((m) => `${m.type} ${m.quantityDelta}`),
      onHand: balance.onHand,
    };
  });

const amount = (page: Page, label: string) =>
  page
    .locator("dl > div")
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator("dd");

// Fills and confirms a register sale without recording it.
async function prepareSale(
  page: Page,
  f: Fixture,
  quantity: string,
  tender: string,
  balance: string,
) {
  await page.goto(`${erp}/pos?q=${f.sku}`);
  await page
    .getByLabel("Stock location")
    .selectOption({ label: f.location.name });
  await page.getByLabel("Product option").selectOption(f.variantId);
  await page.getByLabel("Quantity", { exact: true }).fill(quantity);
  await page.getByLabel("Cash tender amount (KES)").fill(tender);
  await expect(amount(page, "Balance after tender")).toHaveText(balance);
  await page.getByLabel(/I confirm the selected stock/).check();
}

test("after a shift change, forms the previous cashier left open record no sale or payment under the next cashier", async ({
  page,
}) => {
  test.setTimeout(180000);
  const f = await fixture();
  const signIn = async (tab: Page, email: string) => {
    await tab.goto(`${erp}/login`);
    await tab.getByLabel("Email address").fill(email);
    await tab.getByLabel("Password", { exact: true }).fill(f.password);
    await takeStaffLoginSlot();
    await tab.getByRole("button", { name: "Sign in" }).click();
    await expect(tab.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  };
  let register: Page | undefined;
  try {
    // Cashier A records a part-paid sale, then starts its balance payment and another sale.
    await signIn(page, f.a.email);
    await prepareSale(page, f, "1", "15.00", "KES 25.00");
    await page.getByRole("button", { name: "Record sale" }).click();
    await expect(page).toHaveURL(new RegExp(`^${erp}/orders/[0-9a-f-]{36}$`));
    await expect(amount(page, "Balance")).toHaveText("KES 25.00");
    const afterSale = {
      sales: [{ by: "A", payments: ["A 15.00"] }],
      movements: ["OPENING 5", "SALE -1"],
      onHand: 4,
    };
    expect(await recorded(f)).toEqual(afterSale);
    const tender = page.getByLabel("Additional cash tender");
    const tenderForm = page.locator("form").filter({ has: tender });
    await tender.fill("10.00");
    await page.getByLabel("I confirm this test cash tender.").check();

    register = await page.context().newPage();
    await prepareSale(register, f, "2", "80.00", "KES 0.00");

    // A normal shift change on the shared register: A signs out and B signs in.
    const shift = await page.context().newPage();
    await shift.goto(`${erp}/`);
    await shift.getByRole("button", { name: "Sign out" }).click();
    await expect(shift).toHaveURL(`${erp}/login`);
    await signIn(shift, f.b.email);
    await shift.close();

    // A's open register sale is not sent under B: no sale, payment or stock change.
    await register.bringToFront();
    await register.getByRole("button", { name: "Record sale" }).click();
    const saleStop = register.getByRole("main").getByRole("alert");
    await expect(saleStop).toContainText(
      "opened under a different staff sign-in",
    );
    await expect(saleStop).toContainText("this sale was not sent");
    await expect(saleStop).toContainText(
      "do not take or record the payment again",
    );
    await expect(saleStop).not.toContainText("could not confirm");
    await expect(register).toHaveURL(`${erp}/pos?q=${f.sku}`);
    expect(await recorded(f)).toEqual(afterSale);

    // A's open balance payment is not sent under B either.
    await page.bringToFront();
    await page.getByRole("button", { name: "Record payment" }).click();
    const tenderStop = tenderForm.getByRole("alert");
    await expect(tenderStop).toContainText(
      "opened under a different staff sign-in",
    );
    await expect(tenderStop).toContainText("this payment was not sent");
    await expect(tenderStop).toContainText("do not take or record cash");
    await expect(tenderStop).not.toContainText("could not confirm");
    await expect(amount(page, "Balance")).toHaveText("KES 25.00");
    expect(await recorded(f)).toEqual(afterSale);

    // Reloaded under B's own sign-in, the order shows the recorded balance and takes B's payment.
    await page.reload();
    await expect(tenderForm.getByRole("alert")).toHaveCount(0);
    await expect(tender).toHaveAttribute("max", "25.00");
    await tender.fill("10.00");
    await page.getByLabel("I confirm this test cash tender.").check();
    await page.getByRole("button", { name: "Record payment" }).click();
    await expect(amount(page, "Balance")).toHaveText("KES 15.00");
    expect(await recorded(f)).toEqual({
      ...afterSale,
      sales: [{ by: "A", payments: ["A 15.00", "B 10.00"] }],
    });
  } finally {
    await register?.close();
    await withDb((db) =>
      db.product.update({
        where: { id: f.productId },
        data: { published: false, archived: true },
      }),
    );
  }
});

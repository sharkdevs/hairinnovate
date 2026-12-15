import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomBytes, randomUUID } from "node:crypto";
import { hashPassword } from "../../apps/api/src/auth/password";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { takeStaffLoginSlot } from "./staff-login-window";

test("receiving against an older purchase order retains the source and reconciles quarantine", async ({
  page,
}, info) => {
  test.setTimeout(Math.max(info.project.timeout, 180000));
  assertTestEnvironment(process.env);
  const erp = `http://127.0.0.1:${Number(info.project.metadata.erpPort ?? 3101)}`;
  const db = new PrismaClient();
  const key = randomUUID();
  const email = `stockroom-${key}@example.invalid`;
  const password = randomBytes(24).toString("base64url");
  const sku = "SYN-WIG-01";
  try {
    const branch = await db.branch.create({
      data: {
        name: "Synthetic stockroom",
        code: `BR-${key}`,
        organisation: {
          create: { name: "Synthetic operations", code: `ORG-${key}` },
        },
      },
    });
    const location = await db.location.create({
      data: {
        branchId: branch.id,
        name: "Sample receiving",
        code: `RC-${key}`,
      },
    });
    const staff = await db.user.create({
      data: {
        name: "Sample stock manager",
        email,
        branchId: branch.id,
        passwordHash: await hashPassword(password),
        roles: { create: { role: { connect: { code: "manager" } } } },
      },
    });
    const { id: variantId } = await db.productVariant.findUniqueOrThrow({
      where: { sku },
    });
    const suppliers = Array.from({ length: 21 }, (_, n) => ({
      id: randomUUID(),
      branchId: branch.id,
      actorId: staff.id,
      name: `Supply ${100 + n}`,
    }));
    await db.supplier.createMany({ data: suppliers });
    const orders = suppliers.map(({ id }, n) => ({
      id: randomUUID(),
      locationId: location.id,
      supplierId: id,
      actorId: staff.id,
      createdAt: new Date(Date.UTC(2025, 0, 1, 0, 0, 20 - n)),
    }));
    const oldest = orders.at(-1)!;
    await db.purchaseOrder.createMany({ data: orders });
    await db.purchaseOrderLine.createMany({
      data: orders.map((o) => ({
        purchaseOrderId: o.id,
        quantity: 5,
        variantId,
      })),
    });

    await page.goto(`${erp}/login`);
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await takeStaffLoginSlot();
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(
      page.getByRole("heading", { name: "Dashboard" }),
    ).toBeVisible();
    await page.goto(`${erp}/procurement?q=${sku}`);
    await page.getByRole("link", { name: "Next purchase orders" }).click();
    await expect(page.locator("#orders")).toContainText("Supply 120");
    await page.getByText("Record goods receipt", { exact: true }).click();
    const receipt = page.locator("details").filter({
      has: page.locator("summary", { hasText: "Record goods receipt" }),
    });
    await receipt
      .getByLabel("Purchase order (optional)")
      .selectOption(oldest.id);
    await receipt
      .getByLabel("Supplier", { exact: true })
      .selectOption(oldest.supplierId);
    await receipt.getByLabel("Receiving location").selectOption(location.id);
    await receipt
      .getByLabel("Variant", { exact: true })
      .selectOption(variantId);
    await receipt.getByLabel("Delivery reference").fill("BOX-120");
    await receipt.getByLabel("Accepted units").fill("3");
    await receipt.getByLabel("Damaged units").fill("1");
    await receipt.getByLabel("Short units").fill("1");
    await receipt.getByRole("button", { name: "Post receipt" }).click();
    const history = page.locator("#receipts");
    await expect(history).toContainText("BOX-120");
    await expect(history).toContainText("Sample stock manager");
    await expect(history).toContainText("3 accepted · 1 damaged · 1 short");
    await page.goto(`${erp}/inventory?q=${sku}&locationId=${location.id}`);
    const movement = page
      .getByRole("row")
      .filter({ hasText: "Damaged on receipt" });
    await expect(movement).toContainText("Supply 120 · BOX-120");
    await expect(movement).toContainText("Sample stock manager");
    await expect(page.locator("#reconciliation")).toContainText("1 of 1");
    await expect(page.locator("#balances tbody tr td")).toHaveText([
      sku,
      "Sample receiving",
      "4",
      "0",
      "1",
      "3",
      "Not set",
    ]);
    await page.getByText("Edit reorder threshold", { exact: true }).click();
    await page.getByText(`${sku} · Sample receiving · Level: Not set`).click();
    await page.getByLabel("Reorder level (units)").fill("3");
    await page
      .getByLabel("Threshold reason")
      .fill("Synthetic receiving review");
    await page.getByRole("button", { name: "Save threshold" }).click();
    await expect
      .poll(async () => {
        const balance = await db.inventoryBalance.findUniqueOrThrow({
          where: {
            variantId_locationId: { variantId, locationId: location.id },
          },
          select: { reorderThreshold: true },
        });
        return balance.reorderThreshold;
      })
      .toBe(3);
    await expect(page.locator("#balances tbody strong")).toHaveText(
      "Low stock",
    );
    await page.getByLabel("Low stock only (balances)").check();
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(page).toHaveURL(/lowStock=true/);
    await expect(page.locator("#balances tbody tr")).toContainText(sku);
    await expect(page.locator("#movements")).toContainText(
      "Damaged on receipt",
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
    expect(
      (await db.purchaseOrder.findUniqueOrThrow({ where: { id: oldest.id } }))
        .status,
    ).toBe("PARTIALLY_RECEIVED");
  } finally {
    await db.$disconnect();
  }
});

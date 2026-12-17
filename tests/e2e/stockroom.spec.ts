import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomBytes, randomUUID } from "node:crypto";
import { hashPassword } from "../../apps/api/src/auth/password";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { takeStaffLoginSlot } from "./staff-login-window";

test("Purchasing orders stock and Inventory receives a partial delivery without cost access", async ({
  page,
}, info) => {
  test.setTimeout(Math.max(info.project.timeout, 180000));
  assertTestEnvironment(process.env);
  const erp = `http://127.0.0.1:${Number(info.project.metadata.erpPort ?? 3101)}`;
  const db = new PrismaClient();
  const key = randomUUID();
  const sku = `HANDOFF-${key}`;
  const supplier = `Delivery ${key}`;
  const signIn = async (role: string) => {
    await page.goto(`${erp}/login`);
    await page.getByLabel("Email address").fill(`${role}@example.test`);
    await page
      .getByLabel("Password", { exact: true })
      .fill(process.env.SEED_PASSWORD!);
    await takeStaffLoginSlot();
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(
      page.getByRole("heading", { name: "Dashboard" }),
    ).toBeVisible();
  };
  try {
    const { id: locationId } = await db.location.findUniqueOrThrow({
      where: { code: "NBO-SHOP" },
    });
    const { id: categoryId } = await db.category.findUniqueOrThrow({
      where: { slug: "wigs" },
    });
    const { variants } = await db.product.create({
      data: {
        categoryId,
        slug: `handoff-${key}`,
        name: `Synthetic handoff ${key}`,
        description: "Unpublished receiving fixture",
        variants: { create: { sku, price: "10.00" } },
      },
      select: { variants: { select: { id: true } } },
    });
    const variantId = variants[0]!.id;
    await signIn("procurement");
    await page.goto(`${erp}/procurement`);
    await page.locator("summary").filter({ hasText: "Suppliers (" }).click();
    await page.getByLabel("Supplier name").fill(supplier);
    await page.getByRole("button", { name: "Add supplier" }).click();
    await expect(page.locator(".stock-suppliers")).toContainText(supplier);
    const filter = new URLSearchParams({ q: sku, supplier });
    await page.goto(`${erp}/procurement?${filter}`);
    const purchase = page.locator("details").filter({
      has: page.locator("summary", { hasText: "Create purchase order" }),
    });
    await purchase.locator("summary").click();
    await purchase
      .getByLabel("Supplier", { exact: true })
      .selectOption({ label: supplier });
    await purchase.getByLabel("Receiving location").selectOption(locationId);
    await purchase
      .getByLabel("Variant", { exact: true })
      .selectOption(variantId);
    await purchase.getByLabel("Units ordered").fill("5");
    await purchase.getByLabel("Unit cost (optional)").fill("7.50");
    await purchase
      .getByRole("button", { name: "Create purchase order" })
      .click();
    await expect(page).toHaveURL(`${erp}/procurement`);
    await expect(page.locator("#orders")).toContainText(sku);
    const order = await db.purchaseOrder.findFirstOrThrow({
      where: { supplier: { name: supplier }, locationId },
    });
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
    await signIn("inventory");
    await page.goto(`${erp}/inventory?${filter}&product=no-match-${key}`);
    await expect(
      page.getByRole("link", { name: "Procurement", exact: true }),
    ).toHaveCount(0);
    const receipt = page.locator("details").filter({
      has: page.locator("summary", { hasText: "Record goods receipt" }),
    });
    await receipt.locator("summary").first().click();
    await expect(receipt.getByLabel("Unit cost (optional)")).toHaveCount(0);
    const po = receipt.getByLabel("Purchase order (optional)");
    await po.selectOption(order.id);
    await receipt
      .getByLabel("Supplier", { exact: true })
      .selectOption(order.supplierId);
    await receipt.getByLabel("Receiving location").selectOption(locationId);
    await receipt
      .getByLabel("Variant", { exact: true })
      .selectOption(variantId);
    await receipt.getByLabel("Delivery reference").fill(key);
    await receipt.getByLabel("Accepted units").fill("3");
    await receipt.getByLabel("Damaged units").fill("1");
    await receipt.getByLabel("Short units").fill("1");
    await receipt.getByRole("button", { name: "Post receipt" }).click();
    await expect(page).toHaveURL(`${erp}/inventory`);
    await expect(page.locator("#receipts")).toContainText(key);
    await page.goto(`${erp}/inventory?${filter}`);
    await expect(page.locator("#balances tbody tr td")).toHaveText([
      sku,
      "Demo shop",
      "4",
      "0",
      "1",
      "3",
      "Not set",
    ]);
    await expect(page.locator("#reconciliation")).toContainText("1 of 1");
    await expect(page.locator("#movements tbody tr")).toHaveCount(2);
    await expect(po).toHaveValue("");
    await expect(po.locator(`option[value="${order.id}"]`)).toContainText(
      "1 outstanding",
    );
    const posted = await db.goodsReceipt.findFirstOrThrow({
      where: { purchaseOrderId: order.id, deliveryReference: key },
      select: {
        id: true,
        actor: { select: { email: true } },
        purchaseOrder: { select: { status: true } },
        lines: { select: { unitCost: true } },
      },
    });
    expect(posted.actor.email).toBe("inventory@example.test");
    expect(posted.purchaseOrder?.status).toBe("PARTIALLY_RECEIVED");
    expect(posted.lines[0]?.unitCost?.toFixed(2)).toBe("7.50");
    expect(
      await db.inventoryMovement.findMany({
        where: { referenceId: posted.id, variantId, locationId },
        orderBy: { quantityDelta: "desc" },
        select: { quantityDelta: true, unavailableDelta: true },
      }),
    ).toEqual([
      { quantityDelta: 3, unavailableDelta: 0 },
      { quantityDelta: 1, unavailableDelta: 1 },
    ]);
  } finally {
    await db.product.updateMany({
      where: { slug: `handoff-${key}` },
      data: { archived: true },
    });
    await db.$disconnect();
  }
});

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
    const pending = page.locator("#orders").getByRole("row").filter({
      hasText: "Supply 120",
    });
    await expect(pending).toContainText("0 of 5 received");
    await expect(
      pending.getByRole("progressbar", { name: `Received units for ${sku}` }),
    ).toHaveAttribute("max", "5");
    await expect(
      page.getByRole("link", { name: `Remove SKU: ${sku}` }),
    ).toHaveAttribute("href", "/procurement");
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
    // Clear filters is a same-page client navigation; every field must reset, not just the text inputs.
    const skuFilter = page.getByLabel("Filter registers by SKU"),
      locationFilter = page.getByLabel("Filter registers by location"),
      lowOnly = page.getByLabel("Low stock only (balances)"),
      balanceHeading = page.locator("#balances h2");
    await expect(locationFilter).toHaveValue(location.id);
    await expect(lowOnly).toBeChecked();
    await expect(balanceHeading).toHaveText("Low stock by location");
    await expect(
      page.getByRole("link", { name: "Remove Low stock" }),
    ).toHaveAttribute("href", `/inventory?q=${sku}&locationId=${location.id}`);
    await page.getByRole("link", { name: "Clear filters" }).click();
    await expect(page).toHaveURL(`${erp}/inventory`);
    await expect(skuFilter).toHaveValue("");
    await expect(locationFilter).toHaveValue("");
    await expect(lowOnly).not.toBeChecked();
    await expect(balanceHeading).toHaveText("Stock by location");
    await skuFilter.fill(sku);
    await page.getByRole("button", { name: "Apply filters" }).click();
    await expect(page).toHaveURL(
      new RegExp(`/inventory\\?q=${sku}&locationId=(&|$)`),
    );
    await expect(page).not.toHaveURL(/lowStock/);
    await expect(locationFilter).toHaveValue("");
    await expect(lowOnly).not.toBeChecked();
    await expect(balanceHeading).toHaveText("Stock by location");
    await expect(page.locator("#balances tbody tr td")).toHaveText([
      sku,
      "Sample receiving",
      "4",
      "0",
      "1",
      "3",
      /^3\s*Low stock$/,
    ]);
    expect(
      (await db.purchaseOrder.findUniqueOrThrow({ where: { id: oldest.id } }))
        .status,
    ).toBe("PARTIALLY_RECEIVED");

    const reason = "Damaged unit returned to supplier";
    const where = { variantId, locationId: location.id };
    const effects = async () => ({
      balance: await db.inventoryBalance.findUniqueOrThrow({
        where: { variantId_locationId: where },
        select: { onHand: true, reserved: true, unavailable: true },
      }),
      adjustments: await db.inventoryMovement.count({
        where: { ...where, type: "ADJUSTMENT" },
      }),
      audits: await db.auditEvent.count({
        where: { actorId: staff.id, action: "inventory.adjust" },
      }),
    });
    const before = {
      balance: { onHand: 4, reserved: 0, unavailable: 1 },
      adjustments: 0,
      audits: 0,
    };
    expect(await effects()).toEqual(before);

    await page.getByText("Adjust stock", { exact: true }).click();
    const adjust = page.locator("details").filter({
      has: page.locator("summary", { hasText: "Adjust stock" }),
    });
    const removeDamaged = async (text: string) => {
      await adjust
        .getByLabel("Variant", { exact: true })
        .selectOption(variantId);
      await adjust
        .getByLabel("Location", { exact: true })
        .selectOption(location.id);
      await adjust
        .getByLabel("Stock affected", { exact: true })
        .selectOption("UNAVAILABLE");
      await adjust
        .getByLabel("Quantity change (positive or negative)")
        .fill("-1");
      await adjust.getByLabel("Reason", { exact: true }).fill(text);
      await adjust.getByRole("button", { name: "Record adjustment" }).click();
    };
    await removeDamaged("   ");
    await expect(adjust.getByRole("alert")).toContainText(
      "rejected these details",
    );
    expect(await effects()).toEqual(before);

    await removeDamaged(reason);
    await expect(page).toHaveURL(`${erp}/inventory`);
    expect(await effects()).toEqual({
      balance: { onHand: 3, reserved: 0, unavailable: 0 },
      adjustments: 1,
      audits: 1,
    });
    const posted = await db.inventoryMovement.findFirstOrThrow({
      where: { ...where, type: "ADJUSTMENT" },
    });
    expect(posted).toMatchObject({
      quantityDelta: -1,
      unavailableDelta: -1,
      reason,
      actorId: staff.id,
    });
    expect(posted.referenceId).not.toBe(posted.id);

    await page.goto(`${erp}/inventory?q=${sku}&locationId=${location.id}`);
    await expect(page.locator("#balances tbody tr td")).toHaveText([
      sku,
      "Sample receiving",
      "3",
      "0",
      "0",
      "3",
      /^3\s*Low stock$/,
    ]);
    await expect(page.locator("#reconciliation")).toContainText("1 of 1");
    const correction = page.getByRole("row").filter({ hasText: reason });
    await expect(correction).toHaveCount(1);
    const fields = correction.getByRole("cell");
    await expect(fields).toHaveCount(8);
    await expect(fields.nth(0)).toHaveText(`${sku} · Sample receiving`);
    await expect(fields.nth(1)).toHaveText("Adjustment");
    await expect(fields.nth(2)).toHaveText("-1");
    await expect(fields.nth(3)).toHaveText("-1");
    await expect(fields.nth(4)).toHaveText(reason);
    await expect(fields.nth(6)).toHaveText("Sample stock manager");
    await expect(fields.nth(7)).not.toBeEmpty();
    const auditLinks = page
      .locator("#movements")
      .getByRole("link", { name: "View audit event" });
    await expect(auditLinks).toHaveCount(1);
    await expect(
      correction.getByRole("link", { name: "View audit event" }),
    ).toHaveAttribute("href", `/audit?q=${posted.id}`);
    await auditLinks.click();
    await expect(page).toHaveURL(`${erp}/audit?q=${posted.id}`);
    const events = page.getByRole("table").locator("tbody tr");
    await expect(events).toHaveCount(1);
    const audit = events.first().getByRole("cell");
    await expect(audit.nth(1)).toHaveText("inventory.adjust");
    await expect(audit.nth(2)).toHaveText(`InventoryMovement · ${posted.id}`);
    await expect(audit.nth(3)).toHaveText("Sample stock manager");
    expect(
      await db.auditEvent.findMany({ where: { entityId: posted.id } }),
    ).toHaveLength(1);
    await page.goto(`${erp}/audit?q=${posted.referenceId}`);
    await expect(
      page.getByText("No audit events", { exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);
  } finally {
    await db.$disconnect();
  }
});

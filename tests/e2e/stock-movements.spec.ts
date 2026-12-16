import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { assertTestEnvironment } from "../../scripts/test-environment";
import { takeStaffLoginSlot } from "./staff-login-window";

const erp = process.env.ERP_URL ?? "http://127.0.0.1:3101";
const panel = (page: Page, summary: string) =>
  page.locator("details").filter({
    has: page.locator("summary", { hasText: summary }),
  });

test("staff transfer between demo locations, then a stale count is refused and a fresh count reconciles", async ({
  page,
}) => {
  test.setTimeout(240000);
  assertTestEnvironment(process.env);
  const db = new PrismaClient();
  const key = randomUUID().slice(0, 8);
  const sku = `MOVE-${key}`;
  const moveReason = `Synthetic shelf move ${key}`,
    laterReason = `Synthetic later move ${key}`,
    staleReason = `Synthetic stale count ${key}`,
    countReason = `Synthetic cycle count ${key}`;
  const staff = await db.user.findUniqueOrThrow({
    where: { email: "inventory@example.test" },
    select: { id: true, name: true, branchId: true },
  });
  const [shop, store] = await Promise.all(
    ["NBO-SHOP", "NBO-STORE"].map((code) =>
      db.location.findUniqueOrThrow({ where: { code } }),
    ),
  );
  expect([shop.branchId, store.branchId]).toEqual([
    staff.branchId,
    staff.branchId,
  ]);
  const category = await db.category.findFirstOrThrow({
    where: { archived: false },
    orderBy: { slug: "asc" },
  });
  // Unpublished, so the synthetic SKU never reaches the shop or the register.
  const product = await db.product.create({
    data: {
      name: `Movement piece ${key}`,
      slug: `movement-${key}`,
      description: "Isolated synthetic stockroom fixture",
      categoryId: category.id,
      variants: { create: { sku, price: "10.00" } },
    },
    select: { id: true, variants: { select: { id: true } } },
  });
  const variantId = product.variants[0]!.id;
  const register = (locationId?: string) =>
    `${erp}/inventory?${new URLSearchParams({ q: sku, ...(locationId && { locationId }) })}`;
  const balance = (location: string) =>
    page
      .locator("#balances tbody tr")
      .filter({ hasText: location })
      .locator("td");
  const movement = (reason: string, type?: string) =>
    page
      .locator("#movements tbody tr")
      .filter({ hasText: reason })
      .filter(
        type
          ? { has: page.getByRole("cell", { name: type, exact: true }) }
          : {},
      );
  const onHand = async (locationId: string) =>
    (
      await db.inventoryBalance.findUniqueOrThrow({
        where: { variantId_locationId: { variantId, locationId } },
      })
    ).onHand;
  const transfer = async (on: Page, units: string, reason: string) => {
    await on.goto(register());
    await on.getByText("Transfer stock", { exact: true }).click();
    const form = panel(on, "Transfer stock");
    await form.getByLabel("Variant", { exact: true }).selectOption(variantId);
    await form.getByLabel("Source location").selectOption(shop.id);
    await form.getByLabel("Destination location").selectOption(store.id);
    await form.getByLabel("Units to transfer").fill(units);
    await form.getByLabel("Transfer reason").fill(reason);
    await form.getByRole("button", { name: "Post transfer" }).click();
    await expect(on).toHaveURL(`${erp}/inventory`);
  };
  const openCount = async (summary: string) => {
    await page.goto(register(store.id));
    await page.getByText("Record a stock count", { exact: true }).click();
    const line = page.getByText(summary, { exact: true });
    await line.click();
    return line.locator("..");
  };
  try {
    await page.goto(`${erp}/login`);
    await page.getByLabel("Email address").fill("inventory@example.test");
    await page
      .getByLabel("Password", { exact: true })
      .fill(process.env.SEED_PASSWORD!);
    await takeStaffLoginSlot();
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(
      page.getByRole("heading", { name: "Dashboard" }),
    ).toBeVisible();
    await expect(page.locator(".staff-top .account")).toContainText(staff.name);

    await page.goto(register());
    await page.getByText("Adjust stock", { exact: true }).click();
    const adjust = panel(page, "Adjust stock");
    await adjust.getByLabel("Variant", { exact: true }).selectOption(variantId);
    await adjust.getByLabel("Location", { exact: true }).selectOption(shop.id);
    await adjust.getByLabel("Quantity change (positive or negative)").fill("6");
    await adjust
      .getByLabel("Reason", { exact: true })
      .fill(`Synthetic opening stock ${key}`);
    await adjust.getByRole("button", { name: "Record adjustment" }).click();
    await expect(page).toHaveURL(`${erp}/inventory`);

    // One transfer posts a paired movement at each end and moves the balance between them.
    await transfer(page, "2", moveReason);
    await page.goto(register());
    await expect(balance("Demo shop")).toHaveText([
      sku,
      "Demo shop",
      "4",
      "0",
      "0",
      "4",
      "Not set",
    ]);
    await expect(balance("Demo storeroom")).toHaveText([
      sku,
      "Demo storeroom",
      "2",
      "0",
      "0",
      "2",
      "Not set",
    ]);
    await expect(movement(moveReason)).toHaveCount(2);
    for (const [location, type, delta] of [
      ["Demo shop", "Transfer out", "-2"],
      ["Demo storeroom", "Transfer in", "2"],
    ]) {
      const cells = movement(moveReason, type).getByRole("cell");
      await expect(cells).toHaveCount(8);
      await expect(cells.nth(0)).toHaveText(`${sku} · ${location}`);
      await expect(cells.nth(2)).toHaveText(delta);
      await expect(cells.nth(3)).toHaveText("0");
      await expect(cells.nth(4)).toHaveText(moveReason);
      await expect(cells.nth(5)).toContainText(
        "Stock transfer · Demo shop to Demo storeroom",
      );
      await expect(cells.nth(6)).toHaveText(staff.name);
    }
    await expect(page.locator("#reconciliation")).toContainText("2 of 2");
    const moved = await db.stockTransfer.findFirstOrThrow({
      where: { variantId, reason: moveReason },
    });
    expect(moved).toMatchObject({
      fromLocationId: shop.id,
      toLocationId: store.id,
      quantity: 2,
      actorId: staff.id,
    });
    expect(
      (
        await db.inventoryMovement.findMany({
          where: { referenceId: moved.id },
          orderBy: { quantityDelta: "asc" },
        })
      ).map((m) => [m.type, m.locationId, m.quantityDelta, m.actorId]),
    ).toEqual([
      ["TRANSFER_OUT", shop.id, -2, staff.id],
      ["TRANSFER_IN", store.id, 2, staff.id],
    ]);
    expect(
      await db.auditEvent.count({
        where: { action: "inventory.transfer", entityId: moved.id },
      }),
    ).toBe(1);

    // A count opened before another change is refused instead of overwriting it.
    const stale = await openCount(`${sku} · Demo storeroom · 2 on hand`);
    await stale.getByLabel("Counted units").fill("1");
    await stale.getByLabel("Count reason").fill(staleReason);
    const other = await page.context().newPage();
    await transfer(other, "1", laterReason);
    await other.close();
    await stale.getByRole("button", { name: "Post count" }).click();
    await expect(stale.getByRole("alert")).toContainText(
      "The record changed or conflicts with an existing entry.",
    );
    expect([await onHand(shop.id), await onHand(store.id)]).toEqual([3, 3]);
    expect(await db.stockCount.count({ where: { reason: staleReason } })).toBe(
      0,
    );
    expect(await db.stockCountLine.count({ where: { variantId } })).toBe(0);
    expect(
      await db.inventoryMovement.count({ where: { variantId, type: "COUNT" } }),
    ).toBe(0);

    // A fresh count keeps its reason and original expectation and settles the final quantity.
    const count = await openCount(`${sku} · Demo storeroom · 3 on hand`);
    await count.getByLabel("Counted units").fill("1");
    await count.getByLabel("Count reason").fill(countReason);
    await count.getByRole("button", { name: "Post count" }).click();
    await expect(page).toHaveURL(`${erp}/inventory`);
    await page.goto(register(store.id));
    await expect(balance("Demo storeroom")).toHaveText([
      sku,
      "Demo storeroom",
      "1",
      "0",
      "0",
      "1",
      "Not set",
    ]);
    await expect(movement(countReason)).toHaveCount(1);
    const counted = movement(countReason).getByRole("cell");
    await expect(counted.nth(0)).toHaveText(`${sku} · Demo storeroom`);
    await expect(counted.nth(1)).toHaveText("Count");
    await expect(counted.nth(2)).toHaveText("-2");
    await expect(counted.nth(4)).toHaveText(countReason);
    await expect(counted.nth(5)).toContainText(
      "Stock count · Count 1 (expected 3)",
    );
    await expect(counted.nth(6)).toHaveText(staff.name);
    await expect(movement(laterReason, "Transfer in")).toHaveCount(1);
    await expect(movement(staleReason)).toHaveCount(0);
    await expect(page.locator("#reconciliation")).toContainText("1 of 1");
    const line = await db.stockCountLine.findFirstOrThrow({
      where: { variantId },
      include: { count: true },
    });
    expect(line).toMatchObject({ expectedOnHand: 3, countedOnHand: 1 });
    expect(line.count).toMatchObject({
      locationId: store.id,
      reason: countReason,
      actorId: staff.id,
    });
    expect(
      await db.auditEvent.count({
        where: { action: "inventory.count", entityId: line.countId },
      }),
    ).toBe(1);

    await page.goto(register());
    await expect(balance("Demo shop").nth(2)).toHaveText("3");
    await expect(balance("Demo storeroom").nth(2)).toHaveText("1");
    await expect(page.locator("#reconciliation")).toContainText("2 of 2");
  } finally {
    await db.product.update({
      where: { id: product.id },
      data: { archived: true },
    });
    await db.$disconnect();
  }
});

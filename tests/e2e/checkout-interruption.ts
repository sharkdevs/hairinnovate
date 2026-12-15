import { expect, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { lock } from "../../apps/api/src/commerce/shared";
import { assertTestEnvironment } from "../../scripts/test-environment";

export async function withDb<T>(work: (db: PrismaClient) => Promise<T>) {
  assertTestEnvironment(process.env);
  const db = new PrismaClient();
  try {
    return await work(db);
  } finally {
    await db.$disconnect();
  }
}

export async function interruptCheckout(
  page: Page,
  cartId: string,
  button: "Place test order" | "Place test trade order",
) {
  await withDb(async (db) => {
    // Hold just this cart until the storefront reports its real 12 s timeout.
    // Ending the transaction releases the lock even if the browser assertion fails.
    await db.$transaction(
      async (tx) => {
        await lock(tx, `cart:${cartId}`);
        await page.getByRole("button", { name: button, exact: true }).click();
        await expect(page.getByRole("main").getByRole("alert")).toContainText(
          /couldn.t confirm whether your order was placed/,
          { timeout: 30000 },
        );
      },
      { maxWait: 5000, timeout: 60000 },
    );
    // The API can now commit. Do not start recovery until that order exists.
    await expect
      .poll(() => db.order.count({ where: { cartId } }), { timeout: 30000 })
      .toBe(1);
  });
}

import { expect, type Page } from "@playwright/test";

/**
 * Adds the selected option from a product page. The shopper stays on the same page and is told exactly what
 * was added, so the URL must not change.
 */
export async function addToCart(page: Page) {
  const url = page.url();
  await page.getByRole("button", { name: "Add to cart", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "to your cart" }),
  ).toBeVisible();
  expect(page.url()).toBe(url);
}

/** Adds, then opens the cart from the confirmation, as a shopper who has finished browsing would. */
export async function addAndOpenCart(page: Page) {
  await addToCart(page);
  await page.getByRole("link", { name: "View cart" }).click();
  await expect(
    page.getByRole("heading", { name: "Your cart", exact: true }),
  ).toBeVisible();
}

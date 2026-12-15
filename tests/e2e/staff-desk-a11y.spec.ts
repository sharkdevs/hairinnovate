import { randomUUID } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { takeStaffLoginSlot } from "./staff-login-window";

const erp = process.env.ERP_URL ?? "http://127.0.0.1:3101";

// Failure output names only the screen and issue category; traces would retain the sign-in and page content.
test.use({ trace: "off", screenshot: "off" });

async function focusWithKeyboard(page: Page, target: Locator) {
  const key = await target.evaluate((el) => {
    const active = document.activeElement;
    return active &&
      active !== document.body &&
      el.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_FOLLOWING
      ? "Shift+Tab"
      : "Tab";
  });
  for (let presses = 0; presses < 80; presses++) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press(key);
  }
  throw new Error("Keyboard focus did not reach the expected control");
}

async function expectVisibleFocus(target: Locator) {
  await expect(target).toBeFocused();
  await expect(target).toBeInViewport();
  expect(
    await target.evaluate((el) => {
      const style = getComputedStyle(el);
      return (
        el.matches(":focus-visible") &&
        style.outlineStyle !== "none" &&
        parseFloat(style.outlineWidth) > 0
      );
    }),
    "keyboard focus indicator",
  ).toBe(true);
}

async function expectUsableScreen(page: Page, screen: string, title: string) {
  await expect(
    page.getByRole("heading", { level: 1, name: title }),
  ).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
  await expect(page.getByRole("main")).toHaveCount(1);
  const layout = await page.evaluate(() => ({
    pageFits: document.documentElement.scrollWidth <= window.innerWidth,
    tables: Array.from(document.querySelectorAll("main table")).map((table) => {
      const wrapper = table.closest<HTMLElement>(".scroll-table");
      const box = (wrapper ?? table).getBoundingClientRect();
      return {
        scrollable:
          !!wrapper &&
          ["auto", "scroll"].includes(getComputedStyle(wrapper).overflowX),
        fits: box.left >= 0 && box.right <= window.innerWidth + 0.5,
      };
    }),
  }));
  expect(layout.pageFits, `${screen}: no page-wide horizontal scroll`).toBe(
    true,
  );
  expect(
    layout.tables
      .map((table, index) =>
        table.scrollable && table.fits ? null : `${screen}: table ${index + 1}`,
      )
      .filter(Boolean),
    "tables stay within the viewport in a horizontal scroller",
  ).toEqual([]);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(
    violations.map(
      ({ id, impact, nodes }) =>
        `${screen}: ${id} (${impact ?? "unknown"}, ${nodes.length})`,
    ),
    "axe violations",
  ).toEqual([]);
}

test("@a11y a signed-in manager reaches desk, sales lookup, stock and reports by keyboard", async ({
  page,
}) => {
  test.setTimeout(180000);
  const issues: string[] = [];
  let screen = "sign-in";
  page.on("pageerror", (error) =>
    issues.push(`${screen}: uncaught ${error.name}`),
  );
  page.on("console", (message) => {
    if (message.type() === "error") issues.push(`${screen}: console error`);
  });
  page.on("requestfailed", (request) => {
    const reason = request.failure()?.errorText ?? "";
    // Navigation and prefetch cancellations are expected while moving between screens.
    if (!/ERR_ABORTED|NS_BINDING_ABORTED/.test(reason))
      issues.push(
        `${screen}: ${request.resourceType()} ${/net::[A-Z_]+/.exec(reason)?.[0] ?? "failed"}`,
      );
  });
  page.on("response", (response) => {
    if (response.status() >= 400)
      issues.push(
        `${screen}: ${response.request().resourceType()} HTTP ${response.status()}`,
      );
  });

  const password = process.env.SEED_PASSWORD;
  expect(password, "Supply the disposable fixture password").toBeTruthy();
  await page.goto(`${erp}/login`);
  await page.getByLabel("Email address").fill("manager@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password!);
  await takeStaffLoginSlot();
  await page.getByLabel("Password", { exact: true }).press("Enter");
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible({
    timeout: 20000,
  });

  screen = "dashboard";
  await page.goto(`${erp}/`);
  // goto resolves while main can still hold the streamed "Loading workspace records…" fallback, which has no controls to tab to.
  await expect(
    page.getByRole("heading", { level: 1, name: "Dashboard" }),
  ).toBeVisible();
  await expect(
    page.getByRole("status").filter({ hasText: "Loading workspace records" }),
  ).toHaveCount(0);
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expectVisibleFocus(skip);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#main$/);
  await expect(
    page.getByRole("main"),
    "fragment navigation focuses main itself",
  ).toBeFocused();
  await page.keyboard.press("Tab");
  expect(
    await page.evaluate(() => !!document.activeElement?.closest("main")),
    "skip link moves keyboard focus into the main content",
  ).toBe(true);
  await expectVisibleFocus(page.locator(":focus"));
  const nav = page.getByRole("navigation", { name: "Staff navigation" });
  for (const name of [
    "Dashboard",
    "Inventory",
    "Point of sale",
    "Customers",
    "Services",
    "Reports",
  ])
    await expect(nav.getByRole("link", { name, exact: true })).toBeVisible();
  await expect(
    nav.getByRole("link", { name: "Dashboard", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expectUsableScreen(page, screen, "Dashboard");

  const open = async (name: string, next: string, title: string) => {
    const link = nav.getByRole("link", { name, exact: true });
    await focusWithKeyboard(page, link);
    await expectVisibleFocus(link);
    screen = next;
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("heading", { level: 1, name: title }),
    ).toBeVisible();
    await expect(link).toHaveAttribute("aria-current", "page");
  };

  await open("Point of sale", "point of sale", "Point of sale");
  const lookup = page.getByRole("search", { name: "Find a contact" });
  const term = lookup.getByRole("searchbox", {
    name: "Search by name or phone",
  });
  await focusWithKeyboard(page, term);
  await expectVisibleFocus(term);
  await page.keyboard.type(`zz-a11y-${randomUUID().slice(0, 8)}`);
  await page.keyboard.press("Enter");
  await expect(
    lookup.getByText("No contact matches that name or phone number."),
  ).toBeVisible();
  await expectUsableScreen(page, screen, "Point of sale");

  await open("Inventory", "inventory", "Inventory");
  await expect(
    page.getByRole("heading", { level: 2, name: "Stock by location" }),
  ).toBeVisible();
  await expectUsableScreen(page, screen, "Inventory");

  await open("Reports", "reports", "Sales reports");
  await expectUsableScreen(page, screen, "Sales reports");

  expect(issues, "unexpected browser errors or failed resources").toEqual([]);
});

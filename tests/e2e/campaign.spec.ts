import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { randomInt, randomUUID } from "node:crypto";
import { takeStaffLoginSlot } from "./staff-login-window";
import { addAndOpenCart } from "./cart-steps";

const shop = process.env.STOREFRONT_URL ?? "http://127.0.0.1:3100",
  erp = process.env.ERP_URL ?? "http://127.0.0.1:3101";

async function signIn(page: Page) {
  const password = process.env.SEED_PASSWORD;
  expect(password, "Local SEED_PASSWORD is required").toBeTruthy();
  await page.goto(`${erp}/login`);
  await page.getByLabel("Email address").fill("admin@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password!);
  await takeStaffLoginSlot();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
}
async function campaignCookie(context: BrowserContext) {
  const cookie = (await context.cookies(shop)).find(
    (c) => c.name === "hi_campaign",
  );
  return cookie && { ...cookie, value: decodeURIComponent(cookie.value) };
}
const row = (page: Page, label: string) =>
  page
    .locator("main dl > div")
    .filter({ has: page.getByText(label, { exact: true }) })
    .locator("dd");

test("@smoke a tagged landing carries content, term, landing label and referral host to staff order detail only", async ({
  page,
  browser,
}) => {
  test.setTimeout(180000);
  const tag = `synthetic-${randomUUID().slice(0, 8)}`;
  const tags = `utm_source=synthetic-newsletter&utm_medium=email&utm_campaign=${tag}&utm_content=hero-link&utm_term=wave%20wig`;
  await page.goto(
    `${shop}/shop/sample-studio-wig?${tags}&code=PRIVATE-CODE#fragment`,
    { referer: "https://news.synthetic-referrer.example/story?id=7&token=x" },
  );
  const landed = await campaignCookie(page.context());
  expect(landed?.httpOnly).toBe(true);
  expect(JSON.parse(landed!.value)).toEqual({
    source: "synthetic-newsletter",
    medium: "email",
    campaign: tag,
    content: "hero-link",
    term: "wave wig",
    landingPage: "product",
    referralDomain: "news.synthetic-referrer.example",
  });
  expect(landed!.value).not.toMatch(/PRIVATE|fragment|story|token|https?:/);

  // Prefetches, private routes, untagged navigation and a repeat of the same tags leave the first landing alone.
  const unchanged = async (step: string) =>
    expect(
      (await campaignCookie(page.context()))?.value,
      `${step} must not replace the first landing`,
    ).toBe(landed!.value);
  for (const headers of [
    { "next-router-prefetch": "1", rsc: "1" },
    { "next-router-segment-prefetch": "/_tree", rsc: "1" },
    { purpose: "prefetch" },
    { "sec-purpose": "prefetch" },
  ] as Record<string, string>[]) {
    await page
      .context()
      .request.get(`${shop}/contact?utm_source=prefetched-only`, { headers });
    await unchanged(`prefetch ${Object.keys(headers)[0]}`);
  }
  await page.goto(`${shop}/cart?utm_source=bag-tag`);
  await page.goto(`${shop}/track?utm_source=lookup-tag`);
  await unchanged("a tagged private route");
  await page.goto(`${shop}/?${tags}`, {
    referer: "https://other.synthetic-referrer.example/",
  });
  await unchanged("the same tags on another landing");
  const banner = page.getByRole("banner");
  const menu = banner.getByRole("button", { name: "Menu" });
  if (await menu.isVisible()) await menu.click();
  await banner.getByRole("link", { name: "Shop", exact: true }).first().click();
  await expect(page).toHaveURL(`${shop}/shop`);
  await unchanged("client navigation");

  await page.goto(`${shop}/shop/sample-studio-wig`);
  await addAndOpenCart(page);
  await page.getByRole("link", { name: "Continue to checkout" }).click();
  await page.getByLabel("Full name").fill(`Synthetic campaign shopper ${tag}`);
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
  await expect(page.locator("main")).not.toContainText(
    /synthetic-newsletter|hero-link|wave wig|synthetic-referrer|Landing page/,
  );
  await expect(page.locator("main")).not.toContainText(tag);

  await signIn(page);
  await page.getByRole("link", { name: "Orders", exact: true }).click();
  await page.getByRole("link", { name: reference }).click();
  for (const [label, value] of [
    ["Source", "synthetic-newsletter"],
    ["Medium", "email"],
    ["Campaign", tag],
    ["Content", "hero-link"],
    ["Term", "wave wig"],
    ["Landing page", "product"],
    ["Referral domain", "news.synthetic-referrer.example"],
  ])
    await expect(row(page, label)).toHaveText(value);

  // Invalid or phone-shaped tags never start a context in a fresh shopper session.
  const fresh = await browser.newContext();
  try {
    const other = await fresh.newPage();
    await other.goto(`${shop}/?utm_term=0712%20345%20678`);
    await other.goto(`${shop}/shop?utm_campaign=%3Cscript%3E`);
    await other.goto(`${shop}/contact?utm_source=${"a".repeat(81)}`);
    expect(await campaignCookie(fresh)).toBeUndefined();
    // Control: the same request path without prefetch headers does record a context.
    await fresh.request.get(`${shop}/contact?utm_source=synthetic-control`);
    expect(JSON.parse((await campaignCookie(fresh))!.value)).toEqual({
      source: "synthetic-control",
      landingPage: "contact",
    });
  } finally {
    await fresh.close();
  }
});

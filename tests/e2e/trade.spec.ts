import { randomInt, randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { hashPassword } from "../../apps/api/src/auth/password";
import { resolveOfflineIntent } from "../../scripts/offline-provider";
import { interruptCheckout, withDb } from "./checkout-interruption";
import { takeStaffLoginSlot } from "./staff-login-window";
import { addAndOpenCart } from "./cart-steps";

const shop = process.env.STOREFRONT_URL ?? "http://127.0.0.1:3100",
  erp = process.env.ERP_URL ?? "http://127.0.0.1:3101";

// Provision only a synthetic buyer credential. The trade account, approvals, order, stock and attribution go through the real interfaces.
async function provisionBuyer(name: string, phone: string, password: string) {
  return withDb(async (db) => {
    const branch = await db.branch.findUniqueOrThrow({
      where: { code: "NBO" },
      select: { id: true },
    });
    return db.customer.create({
      data: {
        name,
        phone,
        passwordHash: await hashPassword(password),
        branches: { create: { branchId: branch.id } },
      },
      select: { id: true },
    });
  });
}

const sampleBags = () =>
  withDb((db) =>
    db.cartItem.findMany({
      where: { variant: { sku: "SYN-WIG-01" }, cart: { order: null } },
      select: { cartId: true },
    }),
  );

const sampleStock = () =>
  withDb((db) =>
    db.inventoryBalance.findFirstOrThrow({
      where: {
        variant: { sku: "SYN-WIG-01" },
        location: { code: process.env.PILOT_LOCATION_CODE || "NBO-SHOP" },
      },
      select: {
        variantId: true,
        locationId: true,
        onHand: true,
        reserved: true,
      },
    }),
  );

// Compare the committed order and its side effects before and after the browser check.
const tradeOrder = (customerId: string, cartId: string) =>
  withDb(async (db) => {
    const orders = await db.order.findMany({
      where: { OR: [{ customerId }, { cartId }] },
      select: {
        id: true,
        orderNumber: true,
        customerId: true,
        cartId: true,
        channel: true,
        status: true,
        paymentStatus: true,
        total: true,
        currency: true,
        fulfilment: { select: { method: true } },
        items: {
          select: {
            variantId: true,
            quantity: true,
            unitPrice: true,
            lineTotal: true,
          },
        },
        reservations: {
          select: {
            id: true,
            variantId: true,
            locationId: true,
            quantity: true,
            status: true,
            expiresAt: true,
          },
        },
        history: { select: { toStatus: true } },
        payments: { select: { status: true } },
      },
    });
    expect(orders).toHaveLength(1);
    const order = orders[0]!;
    expect(order.reservations).toHaveLength(1);
    const events = await db.outboxEvent.findMany({
      where: { aggregateId: { in: [order.id, order.reservations[0]!.id] } },
      select: { id: true, type: true },
      orderBy: { type: "asc" },
    });
    return {
      ...order,
      total: order.total.toFixed(2),
      items: order.items.map((item) => ({
        ...item,
        unitPrice: item.unitPrice.toFixed(2),
        lineTotal: item.lineTotal.toFixed(2),
      })),
      events,
    };
  });

async function metrics(page: Page) {
  await page.goto(`${erp}/reports`);
  await expect(
    page.getByRole("heading", { name: "Sales by channel" }),
  ).toBeVisible();
  const row = page.locator("tbody tr").filter({
    has: page.getByRole("rowheader", { name: "Trade", exact: true }),
  });
  if (!(await row.count()))
    return { orders: 0, gross: 0, paid: 0, exceptions: 0 };
  const cells = await row.locator("td").allInnerTexts();
  const num = (i: number) =>
    Number(cells[i]!.replace(/^KES\s*/, "").replaceAll(",", ""));
  return { orders: num(0), gross: num(1), paid: num(2), exceptions: num(7) };
}
test("approved wholesale order is recovered after a lost confirmation, linked to a manual conversation and reconciled into the branch sales report", async ({
  page,
  browser,
}) => {
  test.setTimeout(240000);
  const password = process.env.SEED_PASSWORD!;
  const key = randomUUID().slice(0, 8),
    name = `E2E trade ${key}`,
    phone = `+2547${randomInt(10000000, 99999999)}`;
  const list = `E2E list ${key}`,
    business = `E2E business ${key}`,
    campaign = `assisted-${key}`;
  const buyer = await provisionBuyer(name, phone, password);
  await page.goto(`${erp}/login`);
  await page.getByLabel("Email address").fill("manager@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await takeStaffLoginSlot();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  await page.goto(`${erp}/trade`);
  await page.getByText("Base prices", { exact: true }).click();
  await page.getByLabel("List name").fill(list);
  // The chooser names only the first products by name; search reaches this one on any database.
  await page.getByLabel("Search SKUs by name or code").fill("SYN-WIG-01");
  await page.getByRole("button", { name: "Find SKUs" }).click();
  await expect(page.getByText(/Found \d+ SKUs?/)).toBeVisible();
  await page
    .getByLabel("Variant", { exact: true })
    .selectOption({ label: "Sample Studio Wig · SYN-WIG-01" });
  await page.getByLabel("Trade unit price (KES)").fill("25.00");
  await page.getByLabel("SKU minimum units").fill("2");
  await page.getByRole("button", { name: "Create base price list" }).click();
  // Choosers list one page by name; the save returns staff to the exact list it created.
  await expect(
    page.getByRole("status").filter({ hasText: `Base list “${list}” saved.` }),
  ).toBeVisible();
  await expect(
    page
      .getByLabel("Base price list", { exact: true })
      .locator("option")
      .filter({ hasText: list }),
  ).toHaveCount(1);
  await page.getByText("Branch price lists", { exact: true }).click();
  await page
    .getByLabel("Base price list", { exact: true })
    .selectOption({ label: list });
  await page.getByLabel("Minimum units", { exact: true }).fill("2");
  await page.getByRole("button", { name: "Assign branch price list" }).click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: `“${list} · minimum 2” is active for this branch.` }),
  ).toBeVisible();
  await expect(
    page
      .locator('select[name="listId"] option')
      .filter({ hasText: `${list} · minimum 2` }),
  ).toHaveCount(1);
  await page.getByText("Create trade account", { exact: true }).first().click();
  // A branch can have more contacts than the initial choices; find this buyer the way staff would.
  await page.getByLabel("Search by name or phone").fill(phone);
  await page.getByRole("button", { name: "Find contacts" }).click();
  await expect(page.getByText("Showing 1 of 1 matches.")).toBeVisible();
  await page
    .getByLabel("Customer", { exact: true })
    .selectOption({ label: name });
  await page.getByLabel("Business name").fill(business);
  await page
    .getByLabel("Branch price list", { exact: true })
    .selectOption({ label: `${list} · minimum 2` });
  await page.getByRole("button", { name: "Create trade account" }).click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: `Trade account “${business}” opened.` }),
  ).toBeVisible();
  // The return address names the saved account by id only, never the buyer.
  expect(new URL(page.url()).search).toMatch(/^\?aid=[0-9a-f-]{36}$/);
  await page.locator("summary").filter({ hasText: business }).click();
  const account = page
    .locator("details")
    .filter({ has: page.locator("summary").filter({ hasText: business }) });
  await account.getByLabel("Account status").selectOption("APPROVED");
  await account.getByRole("checkbox").check();
  await account.getByRole("button", { name: "Save account status" }).click();
  await expect(
    page.locator("summary").filter({ hasText: business }),
  ).toContainText("Approved");
  const before = await metrics(page);
  const shopper = await browser.newPage();
  let reference = "";
  try {
    await shopper.goto(`${shop}/account`);
    await shopper.getByLabel("Phone number").fill(phone);
    await shopper.getByLabel("Password", { exact: true }).fill(password);
    await shopper.getByRole("button", { name: "Sign in" }).click();
    await expect(
      shopper.getByRole("heading", { name: "Your account" }),
    ).toBeVisible();
    await shopper.goto(`${shop}/shop/sample-studio-wig`);
    // Shared sample SKU: identify only the bag added by this fresh shopper, never a previous run's.
    const existing = new Set((await sampleBags()).map((line) => line.cartId));
    await addAndOpenCart(shopper);
    await shopper
      .getByRole("link", { name: "Review approved trade pricing" })
      .click();
    await expect(
      shopper.getByRole("heading", { name: "Trade quote not available" }),
    ).toBeVisible();
    await expect(
      shopper.getByText(
        /^Your approved trade minimum for SYN-WIG-01 is 2 units; your cart has 1\.$/,
      ),
    ).toBeVisible();
    await expect(
      shopper.getByRole("button", { name: "Change to 2 for SYN-WIG-01" }),
    ).toBeVisible();
    await shopper.getByRole("link", { name: "Return to cart" }).click();
    await shopper.getByLabel("Quantity for SYN-WIG-01").fill("2");
    await shopper.getByRole("button", { name: "Update quantity" }).click();
    await shopper
      .getByRole("link", { name: "Review approved trade pricing" })
      .click();
    await expect(
      shopper.getByRole("heading", { name: "Trade quote", exact: true }),
    ).toBeVisible();
    await expect(
      shopper
        .getByRole("complementary", { name: "Trade quote" })
        .locator("dl > div")
        .filter({ has: shopper.getByText("Items subtotal", { exact: true }) })
        .locator("dd"),
    ).toHaveText("KES 50.00");
    // The trade form's first entry is fulfilment; the pilot notice precedes it.
    await expect(shopper.locator("#checkout-pilot-notice")).toContainText(
      "use fictional details only",
    );
    expect(
      await shopper.evaluate(() => {
        const note = document.getElementById("checkout-pilot-notice"),
          first = document.getElementById("checkout-method");
        return !!(
          note &&
          first &&
          note.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING
        );
      }),
    ).toBe(true);
    const added = (await sampleBags()).filter(
      (line) => !existing.has(line.cartId),
    );
    expect(added).toHaveLength(1);
    const { cartId } = added[0]!;
    const stock = await sampleStock();
    const pickup = shopper.getByRole("radio", { name: /^Pickup/ });
    await expect(pickup).toBeChecked();
    await shopper.getByRole("checkbox").check();
    await interruptCheckout(shopper, cartId, "Place test trade order");
    const placed = await tradeOrder(buyer.id, cartId);
    expect(placed).toMatchObject({
      customerId: buyer.id,
      cartId,
      channel: "TRADE",
      status: "PENDING_PAYMENT",
      paymentStatus: "UNPAID",
      currency: "KES",
      total: "50.00",
      fulfilment: { method: "PICKUP" },
      items: [
        {
          variantId: stock.variantId,
          quantity: 2,
          unitPrice: "25.00",
          lineTotal: "50.00",
        },
      ],
      reservations: [
        {
          variantId: stock.variantId,
          locationId: stock.locationId,
          quantity: 2,
          status: "ACTIVE",
        },
      ],
      history: [{ toStatus: "PENDING_PAYMENT" }],
      payments: [],
      events: [{ type: "OrderCreated" }, { type: "StockReserved" }],
    });
    const held = { ...stock, reserved: stock.reserved + 2 };
    expect(await sampleStock()).toEqual(held);

    await shopper.getByRole("link", { name: "Edit cart" }).click();
    await expect(
      shopper.getByRole("heading", {
        name: /This cart can.t be ordered again/,
      }),
    ).toBeVisible();
    await expect(
      shopper.getByText("2 in this cart", { exact: true }),
    ).toBeVisible();
    await expect(
      shopper.getByRole("link", { name: "Continue to checkout" }),
    ).toHaveCount(0);
    await shopper.getByRole("button", { name: "Check a trade order" }).click();
    await expect(
      shopper.getByRole("heading", { name: "Check your order" }),
    ).toBeVisible();
    await expect(
      shopper.getByRole("button", { name: /Place test/ }),
    ).toHaveCount(0);
    await expect(shopper.getByLabel("Full name")).toHaveCount(0);
    await expect(
      shopper.getByText(/Trade quote|Items subtotal|Order total/),
    ).toHaveCount(0);
    await expect(pickup).toBeChecked();
    await shopper
      .getByRole("checkbox", { name: /exactly the details I used/ })
      .check();
    await shopper.getByRole("button", { name: "Show my order" }).click();
    await expect(shopper).toHaveURL(`${shop}/track`);
    reference = await shopper
      .getByRole("heading", { name: /^HI-/ })
      .innerText();
    expect(reference).toBe(placed.orderNumber);
    await expect(
      shopper.getByText("2 × KES 25.00 · KES 50.00", { exact: true }),
    ).toBeVisible();
    expect(await tradeOrder(buyer.id, cartId)).toEqual(placed);
    expect(await sampleStock()).toEqual(held);
    await shopper
      .getByRole("button", { name: "Initiate test payment" })
      .click();
    await expect(shopper.getByRole("status")).toContainText(
      "Test payment initiated",
    );
    await resolveOfflineIntent("test", reference, "SUCCEEDED");
    await shopper.getByRole("link", { name: "Refresh status" }).click();
    await expect(shopper.getByText("Confirmed", { exact: true })).toBeVisible();
    const paid = await tradeOrder(buyer.id, cartId);
    expect(paid).toMatchObject({
      id: placed.id,
      payments: [{ status: "SUCCEEDED" }],
      reservations: [
        { id: placed.reservations[0]!.id, quantity: 2, status: "COMMITTED" },
      ],
    });
    expect(await sampleStock()).toEqual({ ...stock, onHand: stock.onHand - 2 });
  } finally {
    await shopper.close();
  }
  await page.goto(`${erp}/inbox`);
  await page.getByLabel("Enquiry channel").selectOption("WHATSAPP_MANUAL");
  await page.getByLabel("Contact name").fill(name);
  await page.getByLabel("Phone number").fill(phone);
  await page.getByRole("button", { name: "Open contact record" }).click();
  await page.getByLabel("Team member").selectOption({ label: "Demo admin" });
  await page.getByRole("button", { name: "Assign record" }).click();
  await expect(
    page.locator("section.panel > p").filter({ hasText: /^Demo admin$/ }),
  ).toBeVisible();
  await page
    .getByLabel("New internal note")
    .fill(`Synthetic manual enquiry ${key}`);
  await page.getByRole("button", { name: "Save note (do not send)" }).click();
  await expect(
    page.getByText(`Synthetic manual enquiry ${key}`, { exact: true }),
  ).toBeVisible();
  await page
    .getByLabel("Related customer order")
    .selectOption({ label: reference });
  await page.getByLabel("Campaign (optional)").fill(campaign);
  await page.getByRole("button", { name: "Link order" }).click();
  await expect(
    page.getByText(new RegExp(`whatsapp · ${campaign}`)),
  ).toBeVisible();
  await page.goto(`${erp}/inbox`);
  await page.getByLabel("Enquiry channel").selectOption("INSTAGRAM_MANUAL");
  await page.getByLabel("Contact name").fill(name);
  await page.getByLabel("Phone number").fill(phone);
  await page.getByRole("button", { name: "Open contact record" }).click();
  await page
    .getByLabel("Related customer order")
    .selectOption({ label: reference });
  await page.getByLabel("Campaign (optional)").fill(campaign);
  await page.getByRole("button", { name: "Link order" }).click();
  await expect(
    page.getByText(new RegExp(`instagram · ${campaign}`)),
  ).toBeVisible();
  const after = await metrics(page);
  expect(after).toEqual({
    orders: before.orders + 1,
    gross: before.gross + 50,
    paid: before.paid + 50,
    exceptions: before.exceptions,
  });
  await page.goto(erp);
  const channels = page.locator("section").filter({
    has: page.getByRole("heading", { name: "Channel performance" }),
  });
  await expect(
    channels.getByText(
      new RegExp(`^Trade\\s*Orders: ${after.orders}\\s*Sales share`),
    ),
  ).toBeVisible();
  await expect(
    page
      .getByRole("region", { name: "Order sources and campaigns" })
      .getByRole("rowheader", { name: "Manual enquiry" })
      .first(),
  ).toBeVisible();
});

test("a saved list and account stay selectable behind a full page of similar names", async ({
  page,
}) => {
  test.setTimeout(180000);
  const password = process.env.SEED_PASSWORD!;
  const key = randomUUID().slice(0, 8),
    target = `Salon ${key}`,
    business = `Salon ${key} buyer`,
    buyerName = `E2E salon buyer ${key}`,
    phone = `+2547${randomInt(10000000, 99999999)}`;
  await provisionBuyer(buyerName, phone, password);
  // Synthetic crowd: 21 active branch lists whose names contain the new list's name and sort before it,
  // and an existing account with the same business name. One page holds 20 by name.
  await withDb(async (db) => {
    const branch = await db.branch.findUniqueOrThrow({
      where: { code: "NBO" },
      select: { id: true },
    });
    let first = "";
    for (let i = 1; i <= 21; i++) {
      const list = await db.priceList.create({
        data: {
          name: `A Salon ${key} ${String(i).padStart(2, "0")}`,
          currency: "KES",
          tradeLists: {
            create: { branchId: branch.id, minimumUnits: 1, active: true },
          },
        },
        select: { tradeLists: { select: { id: true } } },
      });
      first ||= list.tradeLists[0]!.id;
    }
    const twin = await db.customer.create({
      data: {
        name: `E2E salon twin ${key}`,
        phone: `+2547${randomInt(10000000, 99999999)}`,
        branches: { create: { branchId: branch.id } },
      },
      select: { id: true },
    });
    await db.tradeAccount.create({
      data: { customerId: twin.id, priceListId: first, businessName: business },
    });
  });
  await page.goto(`${erp}/login`);
  await page.getByLabel("Email address").fill("manager@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await takeStaffLoginSlot();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();

  await page.goto(`${erp}/trade`);
  await page.getByText("Base prices", { exact: true }).click();
  await page.getByLabel("List name").fill(target);
  await page.getByLabel("Search SKUs by name or code").fill("SYN-WIG-01");
  await page.getByRole("button", { name: "Find SKUs" }).click();
  await expect(page.getByText(/Found \d+ SKUs?/)).toBeVisible();
  await page
    .getByLabel("Variant", { exact: true })
    .selectOption({ label: "Sample Studio Wig · SYN-WIG-01" });
  await page.getByLabel("Trade unit price (KES)").fill("30.00");
  await page.getByLabel("SKU minimum units").fill("1");
  await page.getByRole("button", { name: "Create base price list" }).click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: `Base list “${target}” saved.` }),
  ).toBeVisible();
  await page.getByText("Branch price lists", { exact: true }).click();
  // The exact saved list is offered, and staff still choose it themselves.
  const baseChoice = page.getByLabel("Base price list", { exact: true });
  await expect(baseChoice).toHaveValue("");
  await expect(baseChoice.locator("option")).toHaveText(["Choose…", target]);
  await baseChoice.selectOption({ label: target });
  await page.getByLabel("Minimum units", { exact: true }).fill("3");
  await page.getByRole("button", { name: "Assign branch price list" }).click();
  await expect(
    page.getByRole("status").filter({
      hasText: `“${target} · minimum 3” is active for this branch.`,
    }),
  ).toBeVisible();
  const scoped = page.url();
  expect(new URL(scoped).search).toMatch(/^\?lid=[0-9a-f-]{36}$/);
  const listChoice = page.getByLabel("Branch price list", { exact: true });
  await expect(listChoice).toHaveValue("");
  await expect(listChoice.locator("option")).toHaveText([
    "Choose…",
    `${target} · minimum 3`,
  ]);

  // By name alone, the similar lists fill the first page and the saved one is out of reach.
  await page.goto(
    `${erp}/trade?bq=${encodeURIComponent(target)}&lq=${encodeURIComponent(target)}`,
  );
  await expect(
    page
      .getByLabel("Base price list", { exact: true })
      .locator("option")
      .filter({ hasText: new RegExp(`^${target}$`) }),
  ).toHaveCount(0);
  await expect(
    page
      .getByLabel("Branch price list", { exact: true })
      .locator("option")
      .filter({ hasText: `${target} · minimum 3` }),
  ).toHaveCount(0);

  await page.goto(scoped);
  await page.getByText("Create trade account", { exact: true }).first().click();
  await page.getByLabel("Search by name or phone").fill(phone);
  await page.getByRole("button", { name: "Find contacts" }).click();
  await expect(page.getByText("Showing 1 of 1 matches.")).toBeVisible();
  await page
    .getByLabel("Customer", { exact: true })
    .selectOption({ label: buyerName });
  await page.getByLabel("Business name").fill(business);
  await listChoice.selectOption({ label: `${target} · minimum 3` });
  await page.getByRole("button", { name: "Create trade account" }).click();
  await expect(
    page
      .getByRole("status")
      .filter({ hasText: `Trade account “${business}” opened.` }),
  ).toBeVisible();
  expect(new URL(page.url()).search).toMatch(/^\?aid=[0-9a-f-]{36}$/);
  // Two accounts share the business name; the register shows only the one just opened.
  const opened = page.locator("summary").filter({ hasText: business });
  await expect(opened).toHaveCount(1);
  await opened.click();
  await expect(
    page.getByText(`${buyerName} · ${phone} · ${target}`, { exact: true }),
  ).toBeVisible();
  await page.goto(`${erp}/trade?aq=${encodeURIComponent(business)}`);
  await expect(
    page.locator("summary").filter({ hasText: business }),
  ).toHaveCount(2);
});

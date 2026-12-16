import { expect, test } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { postMovement } from "../../apps/api/src/inventory/ledger";
import { assertTestEnvironment } from "../../scripts/test-environment";

test("Find your length opens the exact shade and price while browsing starts at the cheapest available length", async ({
  page,
}) => {
  assertTestEnvironment(process.env);
  const db = new PrismaClient();
  const key = randomUUID();
  const slug = `sample-length-${key}`;
  const name = `Guide sample ${key}`;
  const option = (
    code: string,
    length: string,
    price: string,
    colour = "Ink",
  ) => ({
    sku: `SYN-${code}-${key}`,
    attributes: { Length: length, Colour: colour },
    price,
  });
  const guided = option("LONG", "27.5 in", "65.50");
  const cheapest = option("MID", "13 in", "46.00");
  const soldOut = option("OUT", "11 in", "12.00");
  try {
    await db.$transaction(
      async (tx) => {
        const location = await tx.location.findUniqueOrThrow({
          where: { code: process.env.PILOT_LOCATION_CODE || "NBO-SHOP" },
        });
        const product = await tx.product.create({
          data: {
            category: { connect: { slug: "wigs" } },
            slug,
            name,
            description: "Synthetic browser fixture.",
            published: true,
            variants: {
              // SKU order, numeric length order and price order deliberately differ.
              create: [
                option("ASH", "27.5 in", "98.00", "Ash"),
                guided,
                cheapest,
                soldOut,
                option("SHORT", "7.5 in", "76.00"),
              ],
            },
          },
          select: { variants: { select: { id: true, sku: true } } },
        });
        for (const { id, sku } of product.variants) {
          if (sku === soldOut.sku) continue;
          await postMovement(tx, {
            variantId: id,
            locationId: location.id,
            type: "OPENING",
            quantityDelta: 2,
            referenceId: id,
            reason: "Synthetic length guide fixture",
          });
        }
      },
      { timeout: 30_000 },
    );

    await page.goto("/");
    const guide = page.getByRole("region", { name: "Find your length" });
    await guide.getByRole("radio", { name: "7.5 in", exact: true }).check();
    await expect(
      guide.getByRole("heading", { name: "In stock at 7.5 in" }),
    ).toBeVisible();
    await guide.getByRole("radio", { name: "27.5 in", exact: true }).check();
    await expect(
      guide.getByRole("heading", { name: "In stock at 27.5 in" }),
    ).toBeVisible();
    const link = guide.getByRole("link", { name });
    await expect(link).toContainText("Colour Ink");
    await expect(link.getByText("KSh 65.50", { exact: true })).toBeVisible();
    await expect(link).toContainText("2 available");
    await link.click();

    const summary = page.locator(".record").filter({
      has: page.getByRole("heading", { name: "Selected option" }),
    });
    await expect(page.getByRole("radio", { name: guided.sku })).toBeChecked();
    await expect(summary).toContainText("Length: 27.5 in");
    await expect(summary).toContainText("Colour: Ink");
    await expect(summary.getByText("KSh 65.50", { exact: true })).toBeVisible();

    await page.goto(`/shop?q=${encodeURIComponent(name)}`);
    const card = page.getByRole("link").filter({
      has: page.getByRole("heading", { name, exact: true }),
    });
    await expect(card).toContainText("From KSh 46.00");
    await card.click();
    const options = page.getByRole("group", { name: "Select an option" });
    await expect(options.locator("label")).toHaveText([
      /Length: 7\.5 in/,
      /Length: 11 in/,
      /Length: 13 in/,
      /Length: 27\.5 in/,
      /Length: 27\.5 in/,
    ]);
    await expect(
      options.getByRole("radio", { name: soldOut.sku }),
    ).toBeDisabled();
    await expect(
      options.getByRole("radio", { name: cheapest.sku }),
    ).toBeChecked();
    await expect(summary).toContainText("Length: 13 in");
    await expect(summary.getByText("KSh 46.00", { exact: true })).toBeVisible();
  } finally {
    await db.product.updateMany({
      where: { slug },
      data: { published: false, archived: true },
    });
    await db.$disconnect();
  }
});

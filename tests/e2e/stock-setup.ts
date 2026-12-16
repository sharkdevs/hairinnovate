import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import {
  available,
  lockBalance,
  postMovement,
} from "../../apps/api/src/inventory/ledger";
import { assertTestEnvironment } from "../../scripts/test-environment";
import type { FullConfig } from "@playwright/test";
import { beginStaffLoginWindow } from "./staff-login-window";

// Keep repeated browser runs independent of previously consumed units, without
// resetting an order or rewriting a ledger balance. Never called by the dev seed.
export default async function prepareBrowserStock(config: FullConfig) {
  assertTestEnvironment(process.env);
  if (config.workers !== 1)
    throw new Error("Run shared database browser journeys with one worker.");
  await beginStaffLoginWindow();
  const db = new PrismaClient();
  try {
    await db.$transaction(
      async (tx) => {
        const location = await tx.location.findUniqueOrThrow({
          where: { code: "NBO-SHOP" },
          select: { id: true, branchId: true },
        });
        const actor = await tx.user.findFirstOrThrow({
          where: {
            email: "inventory@example.test",
            branchId: location.branchId,
            active: true,
          },
          select: { id: true },
        });
        for (const [sku, slug] of [
          ["SYN-WIG-01", "sample-studio-wig"],
          ["SYN-WIG-03", "sample-curl-halo"],
          ["SYN-WIG-02", "sample-straight-bob"],
          ["SYN-BND-01", "sample-yaki-bundle"],
        ] as const) {
          const variant = await tx.productVariant.findFirstOrThrow({
            where: { sku, product: { slug } },
            select: { id: true },
          });
          const key = { variantId: variant.id, locationId: location.id };
          const balance = await lockBalance(tx, key);
          const required = 16 - available(balance);
          if (required > 0)
            await postMovement(tx, {
              ...key,
              type: "ADJUSTMENT",
              quantityDelta: required,
              actorId: actor.id,
              referenceId: randomUUID(),
              reason: "Disposable browser fixture replenishment",
            });
        }
      },
      { timeout: 30_000 },
    );
  } finally {
    await db.$disconnect();
  }
}

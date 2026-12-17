BEGIN;
-- Contact matching, including legacy trade and guest orders, never grants account access.
ALTER TABLE "Order"
  ADD COLUMN "verifiedBuyerId" UUID,
  ADD CONSTRAINT "Order_verifiedBuyerId_fkey" FOREIGN KEY ("verifiedBuyerId")
    REFERENCES "Customer"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT verified_checkout CHECK ("verifiedBuyerId" IS NULL OR (
    "customerId" IS NOT DISTINCT FROM "verifiedBuyerId"
    AND "cartId" IS NOT NULL AND channel IN ('ONLINE', 'TRADE')
  ));
CREATE INDEX "Order_verifiedBuyerId_createdAt_id_idx" ON "Order" ("verifiedBuyerId", "createdAt", id);
COMMIT;

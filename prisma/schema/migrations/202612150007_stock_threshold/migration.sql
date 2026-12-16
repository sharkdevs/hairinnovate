ALTER TABLE "InventoryBalance"
  ADD COLUMN "reorderThreshold" INTEGER,
  ADD CONSTRAINT "stock_reorder_threshold" CHECK ("reorderThreshold" BETWEEN 0 AND 1000000);

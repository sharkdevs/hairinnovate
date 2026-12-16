-- Historical names, options and media cannot be inferred from today's catalogue.
ALTER TABLE "OrderItem" ADD COLUMN "selection" JSONB;

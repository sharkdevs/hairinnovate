-- Prisma models declare relations; these checks also protect non-ORM writers.
ALTER TABLE "InventoryBalance" ADD CONSTRAINT "stock_quantities" CHECK (
  "onHand" >= 0 AND reserved >= 0 AND unavailable >= 0 AND reserved + unavailable <= "onHand"
);
ALTER TABLE "StockReservation" ADD CONSTRAINT "held_quantity" CHECK (quantity > 0);
ALTER TABLE "InventoryMovement" ADD CONSTRAINT "signed_movement" CHECK ("quantityDelta" <> 0);
ALTER TABLE "ProductVariant" ADD CONSTRAINT "retail_price" CHECK (price >= 0);
ALTER TABLE "PriceListItem" ADD CONSTRAINT "trade_price" CHECK (price >= 0 AND "minimumQuantity" > 0);
ALTER TABLE "CartItem" ADD CONSTRAINT "cart_quantity" CHECK (quantity > 0);
ALTER TABLE "OrderItem" ADD CONSTRAINT "sold_quantity" CHECK (quantity > 0 AND "unitPrice" >= 0 AND "lineTotal" >= 0);
ALTER TABLE "Payment" ADD CONSTRAINT "settled_amount" CHECK (amount >= 0 AND captured >= 0 AND refunded >= 0 AND refunded <= captured AND captured <= amount);

CREATE FUNCTION hair_reject_history_rewrite() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Posted history is append-only; post a compensating entry' USING ERRCODE = '23514';
END;
$$;
DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['InventoryMovement','StockReservationHistory','AuditEvent','OrderStatusHistory','PaymentHistory','JobStatusHistory','JobCustodyEvent','CustomerApproval','CustomerConsent'] LOOP
    EXECUTE format('CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION hair_reject_history_rewrite()', tbl);
  END LOOP;
END;
$$;

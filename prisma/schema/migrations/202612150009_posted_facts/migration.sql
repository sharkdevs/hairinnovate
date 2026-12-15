-- One atomic statement: any incompatible existing row aborts the whole upgrade.
DO $posted_facts$
DECLARE
  tbl text;
  previously_guarded text[] := ARRAY[
    'InventoryMovement', 'StockReservationHistory', 'AuditEvent', 'OrderStatusHistory',
    'PaymentHistory', 'JobStatusHistory', 'JobCustodyEvent', 'CustomerApproval',
    'CustomerConsent', 'OfflineNoticeReceipt'
  ];
  issued text[] := ARRAY[
    'SaleReceipt', 'OrderItem', 'PaymentCallbackEvent', 'ReturnLine', 'Shipment', 'DeliveryEvent',
    'StockTransfer', 'StockCount', 'StockCountLine', 'GoodsReceipt', 'GoodsReceiptLine', 'InventoryCommand',
    'ServiceJobItem', 'JobAssignment', 'JobQuote', 'QuoteLine', 'MaterialConsumption',
    'JobQualityCheck', 'JobSettlement', 'JobHandover'
  ];
BEGIN
  -- PostgreSQL orders numeric NaN above even positive infinity. Keep optional amounts nullable.
  CREATE FUNCTION hair_valid_amount(numeric) RETURNS boolean
    LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $amount$
      SELECT $1 IS NULL OR ($1 >= 0 AND $1 < 'Infinity'::numeric)
    $amount$;

  ALTER TABLE "Order" ADD CONSTRAINT order_amounts CHECK (
    hair_valid_amount(subtotal) AND hair_valid_amount("discountTotal")
    AND hair_valid_amount("deliveryFee") AND hair_valid_amount("taxTotal")
    AND hair_valid_amount(total) AND hair_valid_amount(paid) AND hair_valid_amount(refunded)
    AND refunded <= paid AND paid <= total AND "discountTotal" <= subtotal
    AND total = subtotal - "discountTotal" + "deliveryFee" + COALESCE("taxTotal", 0)
  );
  ALTER TABLE "OrderItem" ADD CONSTRAINT issued_line_amounts CHECK (
    hair_valid_amount("unitPrice") AND hair_valid_amount("lineTotal")
    AND "lineTotal" = quantity * "unitPrice"
  );
  ALTER TABLE "SaleReceipt" ADD CONSTRAINT receipt_amounts CHECK (
    hair_valid_amount("amountPaid") AND hair_valid_amount(balance)
  );
  ALTER TABLE "Payment" ADD CONSTRAINT payment_amounts CHECK (
    hair_valid_amount(amount) AND hair_valid_amount(captured) AND hair_valid_amount(refunded)
  );
  ALTER TABLE "Refund" ADD CONSTRAINT refund_amount CHECK (hair_valid_amount(amount));
  ALTER TABLE "ProductVariant" ADD CONSTRAINT variant_amount CHECK (hair_valid_amount(price));
  ALTER TABLE "PriceListItem" ADD CONSTRAINT list_amount CHECK (hair_valid_amount(price));
  ALTER TABLE "CreditAccount" ADD CONSTRAINT credit_amount CHECK (hair_valid_amount("creditLimit"));
  ALTER TABLE "InventoryMovement" ADD CONSTRAINT movement_cost CHECK (hair_valid_amount("unitCost"));
  ALTER TABLE "PurchaseOrderLine" ADD CONSTRAINT purchase_cost CHECK (hair_valid_amount("unitCost"));
  ALTER TABLE "GoodsReceiptLine" ADD CONSTRAINT receipt_cost CHECK (hair_valid_amount("unitCost"));
  ALTER TABLE "ServiceType" ADD CONSTRAINT service_price CHECK (hair_valid_amount("indicativePrice"));
  ALTER TABLE "ServiceJob" ADD CONSTRAINT service_amounts CHECK (
    hair_valid_amount("quotedTotal") AND hair_valid_amount("approvedTotal") AND hair_valid_amount("amountPaid")
    AND ("quotedTotal" IS NULL OR "amountPaid" <= "quotedTotal")
    AND ("approvedTotal" IS NULL OR "amountPaid" <= "approvedTotal")
  );
  ALTER TABLE "JobQuote" ADD CONSTRAINT quote_amounts CHECK (
    hair_valid_amount(total) AND hair_valid_amount(deposit) AND deposit <= total
  );
  ALTER TABLE "QuoteLine" ADD CONSTRAINT quote_line_price CHECK (hair_valid_amount("unitPrice"));
  ALTER TABLE "JobSettlement" ADD CONSTRAINT settlement_amount CHECK (hair_valid_amount(amount));

  FOREACH tbl IN ARRAY issued LOOP
    EXECUTE format('CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON %I
                    FOR EACH ROW EXECUTE FUNCTION hair_reject_history_rewrite()', tbl);
  END LOOP;
  -- TRUNCATE does not invoke row-level DELETE triggers.
  FOREACH tbl IN ARRAY previously_guarded || issued LOOP
    EXECUTE format('CREATE TRIGGER immutable_history_truncate BEFORE TRUNCATE ON %I
                    FOR EACH STATEMENT EXECUTE FUNCTION hair_reject_history_rewrite()', tbl);
  END LOOP;
END $posted_facts$;

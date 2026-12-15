BEGIN;
DO $$
DECLARE
    probe text;
    order_id uuid := gen_random_uuid();
    tender_id uuid := gen_random_uuid();
    refund_id uuid := gen_random_uuid();
BEGIN
    IF current_database() <> 'drill_restored' OR current_user <> 'drill_restore' THEN
        RAISE EXCEPTION 'Posted-facts probes require the disposable restore target';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM "ServiceJob" j
        JOIN "JobHandover" h ON h."jobId" = j.id
        JOIN "JobQuote" q ON q."jobId" = j.id
        JOIN "QuoteLine" l ON l."quoteId" = q.id
        JOIN "CustomerApproval" a ON a."quoteId" = q.id
        WHERE j."jobNumber" = 'DRILL-JOB' AND j."amountPaid" = 120
          AND j."amountPaid" = (SELECT sum(amount) FROM "JobSettlement" WHERE "jobId" = j.id)
          AND 2 = (SELECT count(DISTINCT ("createdAt" AT TIME ZONE 'Africa/Nairobi')::date)
                   FROM "JobSettlement" WHERE "jobId" = j.id)
          AND q.total = l.quantity * l."unitPrice"
        GROUP BY j.id
        HAVING count(*) FILTER (WHERE q.revision = 1 AND a.decision = 'REJECTED' AND q.total = 60) = 1
           AND count(*) FILTER (WHERE q.revision = 2 AND a.decision = 'APPROVED' AND q.total = j."approvedTotal") = 1
    ) THEN
        RAISE EXCEPTION 'Issued service revisions, settlements or handover did not survive the upgrade';
    END IF;

    FOREACH probe IN ARRAY ARRAY[
        'UPDATE "Order" SET refunded = -1',
        'UPDATE "Order" SET refunded = paid + 1',
        'UPDATE "Order" SET paid = total + 1',
        'UPDATE "Order" SET "discountTotal" = -1, total = subtotal + 1',
        'UPDATE "Order" SET "discountTotal" = subtotal + 1, "deliveryFee" = total + 1',
        'UPDATE "Order" SET "deliveryFee" = -1, subtotal = total + 1',
        'UPDATE "Order" SET "taxTotal" = -1, subtotal = total + 1',
        'UPDATE "Order" SET total = total + 1',
        'UPDATE "Order" SET paid = ''NaN''',
        'UPDATE "Order" SET subtotal = ''NaN'', total = ''NaN''',
        'UPDATE "Payment" SET amount = ''NaN''',
        'UPDATE "ServiceJob" SET "amountPaid" = ''NaN''',
        'UPDATE "ProductVariant" SET price = ''NaN''',
        'INSERT INTO "JobQuote" (id, "jobId", revision, scope, total, deposit, currency, "actorId")
         SELECT gen_random_uuid(), "jobId", 3, scope, 120, 121, currency, "actorId"
         FROM "JobQuote" WHERE revision = 2'
    ] LOOP
        BEGIN
            EXECUTE probe;
            RAISE EXCEPTION 'Invalid money accepted: %', probe;
        EXCEPTION WHEN check_violation THEN NULL;
        END;
    END LOOP;

    FOREACH probe IN ARRAY ARRAY[
        'UPDATE "OrderItem" SET selection = NULL',
        'DELETE FROM "SaleReceipt"',
        'UPDATE "JobQuote" SET scope = ''Rewritten'' WHERE revision = 1',
        'DELETE FROM "QuoteLine"',
        'UPDATE "JobSettlement" SET amount = 0',
        'DELETE FROM "JobHandover"',
        'TRUNCATE "InventoryMovement"',
        'TRUNCATE "AuditEvent"',
        'TRUNCATE "OfflineNoticeReceipt"',
        'TRUNCATE "SaleReceipt"',
        'TRUNCATE "GoodsReceiptLine"',
        'TRUNCATE "PaymentCallbackEvent"',
        'TRUNCATE "DeliveryEvent"',
        'TRUNCATE "ReturnLine"',
        'TRUNCATE "JobSettlement"'
    ] LOOP
        BEGIN
            EXECUTE probe;
            RAISE EXCEPTION 'Destructive statement accepted: %', probe;
        EXCEPTION WHEN check_violation THEN
            IF SQLERRM NOT LIKE 'Posted history is append-only%' THEN RAISE; END IF;
        END;
    END LOOP;

    -- Zero-value imports, optional tax, split collection and a subsequent refund.
    INSERT INTO "Order" (id, "orderNumber", "branchId", "locationId", channel, status,
                         currency, subtotal, total, "createdAt")
    SELECT order_id, 'DRILL-ZERO', "branchId", "locationId", 'POS', 'CONFIRMED', 'KES', 0, 0, '2026-04-09 23:59+03'
    FROM "Order" WHERE "orderNumber" = 'DRILL-ORDER';
    BEGIN
        INSERT INTO "OrderItem" (id, "orderId", "variantId", sku, quantity, "unitPrice", "lineTotal")
        SELECT gen_random_uuid(), order_id, "variantId", sku, 2, 50, 99 FROM "OrderItem" LIMIT 1;
        RAISE EXCEPTION 'Mismatched issued line total accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    UPDATE "Order" SET subtotal = 100, "discountTotal" = 10, "deliveryFee" = 2, "taxTotal" = 1,
        total = 93, paid = 20, "paymentStatus" = 'PARTIALLY_PAID' WHERE id = order_id;
    INSERT INTO "OrderItem" (id, "orderId", "variantId", sku, quantity, "unitPrice", "lineTotal")
    SELECT gen_random_uuid(), order_id, "variantId", sku, 2, 50, 100 FROM "OrderItem" LIMIT 1;
    INSERT INTO "Payment" (id, "orderId", method, amount, captured, currency, status, "createdAt")
    VALUES (tender_id, order_id, 'CASH', 20, 20, 'KES', 'SUCCEEDED', '2026-04-10 00:00+03'),
           (gen_random_uuid(), order_id, 'CASH', 73, 73, 'KES', 'SUCCEEDED', '2026-04-10 01:00+03');
    UPDATE "Order" SET paid = total, "paymentStatus" = 'SUCCEEDED', status = 'COMPLETED' WHERE id = order_id;
    INSERT INTO "Refund" (id, "paymentId", amount, currency, reason, "requestedBy", "createdAt")
    VALUES (refund_id, tender_id, 10, 'KES', 'Synthetic refund', gen_random_uuid(), '2026-04-10 12:00+03');
    UPDATE "Refund" SET status = 'APPROVED', "decidedBy" = gen_random_uuid(), "decidedAt" = '2026-04-11 00:00+03'
    WHERE id = refund_id;
    UPDATE "Payment" SET refunded = 10, status = 'PARTIALLY_REFUNDED' WHERE id = tender_id;
    UPDATE "Order" SET refunded = 10, "paymentStatus" = 'PARTIALLY_REFUNDED' WHERE id = order_id;
    UPDATE "Order" SET refunded = paid, "paymentStatus" = 'REFUNDED', status = 'REFUNDED' WHERE id = order_id;
    UPDATE "Payment" SET refunded = captured, status = 'REFUNDED' WHERE "orderId" = order_id;
    UPDATE "InventoryBalance" SET reserved = 1;
END $$;
ROLLBACK;

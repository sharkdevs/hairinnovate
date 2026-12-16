DO $$
BEGIN
    IF (SELECT count(*) FROM "Order" WHERE channel = 'POS') <> 1
       OR (SELECT count(*) FROM "OrderItem" i JOIN "Order" o ON o.id = i."orderId" WHERE o.channel = 'POS') <> 1
       OR (SELECT count(*) FROM "Payment") <> 1 OR (SELECT count(*) FROM "SaleReceipt") <> 1
       OR NOT EXISTS (
        SELECT 1
        FROM "Order" o
        JOIN "Branch" b ON b.id = o."branchId"
        JOIN "Organisation" org ON org.id = b."organisationId"
        JOIN "Location" l ON l.id = o."locationId" AND l."branchId" = b.id
        JOIN "OrderItem" i ON i."orderId" = o.id
        JOIN "ProductVariant" v ON v.id = i."variantId" AND v.sku = i.sku
        JOIN "Product" p ON p.id = v."productId"
        JOIN "Category" c ON c.id = p."categoryId"
        JOIN "Payment" t ON t."orderId" = o.id
        JOIN "SaleReceipt" r ON r."orderId" = o.id
        WHERE org.code = 'DRILL-ORG' AND b.code = 'DRILL-BRANCH' AND l.code = 'DRILL-STORE'
          AND c.slug = 'drill-category' AND p.slug = 'drill-product' AND v.sku = 'DRILL-SKU'
          AND o."orderNumber" = 'DRILL-ORDER' AND o.channel = 'POS' AND o.status = 'COMPLETED'
          AND o.currency = 'KES' AND v.currency = o.currency AND t.currency = o.currency AND r.currency = o.currency
          AND i.quantity = 2 AND v.price = 125.25 AND i."unitPrice" = v.price
          AND i."lineTotal" = i.quantity * i."unitPrice" AND o.subtotal = i."lineTotal"
          AND o."discountTotal" = 0 AND o."deliveryFee" = 0 AND o.total = o.subtotal
          AND o.paid = o.total AND o.refunded = 0
          AND o."paymentStatus" = 'SUCCEEDED' AND t.status = o."paymentStatus" AND t.method = 'CASH'
          AND t.amount = o.total AND t.captured = o.paid AND t.refunded = o.refunded
          AND r."receiptNumber" = 'DRILL-RECEIPT' AND r."amountPaid" = t.captured AND r.balance = 0
    ) THEN
        RAISE EXCEPTION 'Restored branch, product, POS line, cash tender or receipt does not reconcile';
    END IF;

    IF (SELECT count(*) FROM "InventoryMovement") <> 2 OR (SELECT count(*) FROM "InventoryBalance") <> 1
       OR NOT EXISTS (
        SELECT 1
        FROM "InventoryBalance" b
        JOIN "InventoryMovement" m USING ("locationId", "variantId")
        JOIN "Order" o ON o."locationId" = b."locationId" AND o.channel = 'POS'
        JOIN "OrderItem" i ON i."orderId" = o.id AND i."variantId" = b."variantId"
        WHERE b."onHand" = 5 AND b.reserved = 0 AND b.unavailable = 0
        GROUP BY b.id
        HAVING sum(m."quantityDelta") = b."onHand" AND sum(m."unavailableDelta") = b.unavailable
           AND count(*) FILTER (WHERE m.type = 'OPENING' AND m."referenceType" = 'OPENING'
                                  AND m."quantityDelta" = 7) = 1
           AND count(*) FILTER (WHERE m.type = 'SALE' AND m."quantityDelta" = -i.quantity
                                  AND m."referenceType" = 'ORDER' AND m."referenceId" = o.id) = 1
    ) THEN
        RAISE EXCEPTION 'Restored opening stock, sale or location balance does not reconcile';
    END IF;

    -- Probe as the restore owner, not the read-only backup role.
    BEGIN
        UPDATE "InventoryMovement" SET reason = 'Rewrite probe' WHERE type = 'SALE';
        RAISE EXCEPTION 'Restored ledger allowed an update';
    EXCEPTION WHEN check_violation THEN
        IF SQLERRM NOT LIKE 'Posted history is append-only%' THEN RAISE; END IF;
    END;
    BEGIN
        DELETE FROM "InventoryMovement" WHERE type = 'SALE';
        RAISE EXCEPTION 'Restored ledger allowed a delete';
    EXCEPTION WHEN check_violation THEN
        IF SQLERRM NOT LIKE 'Posted history is append-only%' THEN RAISE; END IF;
    END;
    BEGIN
        UPDATE "InventoryBalance" SET reserved = "onHand" + 1;
        RAISE EXCEPTION 'Restored balance allowed over-reservation';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        UPDATE "Payment" SET captured = amount + 1;
        RAISE EXCEPTION 'Restored tender allowed over-capture';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
END $$;

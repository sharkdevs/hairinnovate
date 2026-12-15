BEGIN;
DO $$
BEGIN
    IF current_database() <> 'drill_restored' OR current_user <> 'drill_restore' THEN
        RAISE EXCEPTION 'Context probes require the disposable restore target';
    END IF;
END $$;
\if :threshold
DO $$
DECLARE
    probe text;
BEGIN
    -- Mirrors the stock register: available = onHand - reserved - unavailable <= reorderThreshold.
    IF (SELECT count(*) FROM "InventoryBalance") <> 1 OR NOT EXISTS (
        SELECT 1 FROM "InventoryBalance" b
        JOIN "ProductVariant" v ON v.id = b."variantId"
        JOIN "Location" l ON l.id = b."locationId"
        WHERE v.sku = 'DRILL-SKU' AND l.code = 'DRILL-STORE' AND b."reorderThreshold" = 6
          AND b."onHand" - b.reserved - b.unavailable = 5
          AND COALESCE(b."onHand" - b.reserved - b.unavailable <= b."reorderThreshold", false)
    ) THEN
        RAISE EXCEPTION 'Restored reorder threshold or low-stock state differs from fixture';
    END IF;
    FOREACH probe IN ARRAY ARRAY[
        'UPDATE "InventoryBalance" SET "reorderThreshold" = -1',
        'UPDATE "InventoryBalance" SET "reorderThreshold" = 1000001'
    ] LOOP
        BEGIN
            EXECUTE probe;
            RAISE EXCEPTION 'Out-of-range threshold accepted: %', probe;
        EXCEPTION WHEN check_violation THEN NULL;
        END;
    END LOOP;
    UPDATE "InventoryBalance" SET "reorderThreshold" = 1000000;
    UPDATE "InventoryBalance" SET "reorderThreshold" = NULL;
END $$;
\endif
\if :campaign
DO $$
DECLARE
    probe text;
BEGIN
    IF (SELECT count(*) FROM "Order") <> 2 OR NOT EXISTS (
        SELECT 1 FROM "Order" o
        JOIN "OrderItem" i ON i."orderId" = o.id
        JOIN "Order" sale ON sale."orderNumber" = 'DRILL-ORDER' AND sale."branchId" = o."branchId"
        WHERE o."orderNumber" = 'DRILL-WEB' AND o.channel = 'ONLINE' AND o.status = 'CANCELLED'
          AND o."paymentStatus" = 'UNPAID' AND o.paid = 0 AND i.quantity = 1
          AND o.subtotal = i."lineTotal" AND o.total = o.subtotal
          AND o.source = 'instagram' AND o.medium = 'social' AND o.campaign = 'drill-launch'
          AND o."campaignContent" = 'carousel-2' AND o."campaignTerm" = 'body wave'
          AND o."landingPage" = 'product' AND o."referralDomain" = 'l.instagram.com'
          AND sale."campaignContent" IS NULL AND sale."campaignTerm" IS NULL
          AND sale."landingPage" IS NULL AND sale."referralDomain" IS NULL
    ) OR EXISTS (
        SELECT 1 FROM "Order" o WHERE o."orderNumber" = 'DRILL-WEB' AND (
            EXISTS (SELECT 1 FROM "Payment" WHERE "orderId" = o.id)
            OR EXISTS (SELECT 1 FROM "InventoryMovement" WHERE "referenceId" = o.id))
    ) THEN
        RAISE EXCEPTION 'Restored campaign landing context differs from fixture';
    END IF;
    FOREACH probe IN ARRAY ARRAY[
        '"landingPage" = ''checkout''',
        '"referralDomain" = ''https://l.instagram.com/?utm_source=x''',
        '"referralDomain" = ''l.instagram.com/path''',
        '"referralDomain" = ''L.Instagram.com''',
        '"referralDomain" = ''localhost'''
    ] LOOP
        BEGIN
            EXECUTE format('UPDATE "Order" SET %s WHERE "orderNumber" = ''DRILL-WEB''', probe);
            RAISE EXCEPTION 'Unsanitized landing context accepted: %', probe;
        EXCEPTION WHEN check_violation THEN NULL;
        END;
    END LOOP;
    BEGIN
        UPDATE "Order" SET "campaignTerm" = repeat('x', 81) WHERE "orderNumber" = 'DRILL-WEB';
        RAISE EXCEPTION 'Overlong campaign term accepted';
    EXCEPTION WHEN string_data_right_truncation THEN NULL;
    END;
END $$;
\endif
ROLLBACK;

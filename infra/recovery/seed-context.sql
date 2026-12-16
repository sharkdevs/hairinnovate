-- Applied after seed-commerce.sql. psql variables select the columns present in the migration set.
\if :threshold
-- 5 available at or below 6 puts the synthetic SKU on the stock register's low-stock list.
UPDATE "InventoryBalance" b SET "reorderThreshold" = 6
FROM "ProductVariant" v, "Location" l
WHERE v.id = b."variantId" AND l.id = b."locationId" AND v.sku = 'DRILL-SKU' AND l.code = 'DRILL-STORE';
\endif
\if :campaign
-- An expired online checkout: no tender or stock movement, only sanitized landing context.
DO $$
DECLARE
    web_id uuid := gen_random_uuid();
BEGIN
    INSERT INTO "Order" (id, "orderNumber", "branchId", "locationId", channel, status, currency,
                         subtotal, total, source, medium, campaign, "campaignContent", "campaignTerm",
                         "landingPage", "referralDomain", "expiresAt", "createdAt")
    SELECT web_id, 'DRILL-WEB', "branchId", "locationId", 'ONLINE', 'CANCELLED', currency,
           125.25, 125.25, 'instagram', 'social', 'drill-launch', 'carousel-2', 'body wave',
           'product', 'l.instagram.com', '2026-04-09 10:15+03', '2026-04-09 10:00+03'
    FROM "Order" WHERE "orderNumber" = 'DRILL-ORDER';
    INSERT INTO "OrderItem" (id, "orderId", "variantId", sku, quantity, "unitPrice", "lineTotal")
    SELECT gen_random_uuid(), web_id, id, sku, 1, price, price
    FROM "ProductVariant" WHERE sku = 'DRILL-SKU';
END $$;
\endif

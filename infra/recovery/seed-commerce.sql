DO $$
DECLARE
    organisation_id uuid := gen_random_uuid();
    branch_id uuid := gen_random_uuid();
    location_id uuid := gen_random_uuid();
    category_id uuid := gen_random_uuid();
    product_id uuid := gen_random_uuid();
    variant_id uuid := gen_random_uuid();
    order_id uuid := gen_random_uuid();
BEGIN
    INSERT INTO "Organisation" (id, code, name)
    VALUES (organisation_id, 'DRILL-ORG', 'Synthetic organisation');
    INSERT INTO "Branch" (id, code, name, "organisationId")
    VALUES (branch_id, 'DRILL-BRANCH', 'Synthetic branch', organisation_id);
    INSERT INTO "Location" (id, code, name, "branchId")
    VALUES (location_id, 'DRILL-STORE', 'Synthetic store', branch_id);

    INSERT INTO "Category" (id, slug, name)
    VALUES (category_id, 'drill-category', 'Synthetic category');
    INSERT INTO "Product" (id, slug, name, description, "categoryId", "updatedAt")
    VALUES (product_id, 'drill-product', 'Synthetic product', 'Recovery fixture', category_id, now());
    INSERT INTO "ProductVariant" (id, "productId", sku, price, currency)
    VALUES (variant_id, product_id, 'DRILL-SKU', 125.25, 'KES');

    INSERT INTO "Order" (id, "orderNumber", "branchId", "locationId", channel, status,
                         "paymentStatus", currency, subtotal, total, paid)
    VALUES (order_id, 'DRILL-ORDER', branch_id, location_id, 'POS', 'COMPLETED',
            'SUCCEEDED', 'KES', 250.50, 250.50, 250.50);
    INSERT INTO "OrderItem" (id, "orderId", "variantId", sku, quantity, "unitPrice", "lineTotal")
    VALUES (gen_random_uuid(), order_id, variant_id, 'DRILL-SKU', 2, 125.25, 250.50);
    INSERT INTO "Payment" (id, "orderId", method, amount, currency, status, captured)
    VALUES (gen_random_uuid(), order_id, 'CASH', 250.50, 'KES', 'SUCCEEDED', 250.50);
    INSERT INTO "SaleReceipt" (id, "orderId", "receiptNumber", "amountPaid", balance, currency)
    VALUES (gen_random_uuid(), order_id, 'DRILL-RECEIPT', 250.50, 0, 'KES');

    INSERT INTO "InventoryMovement" (id, "variantId", "locationId", type, "quantityDelta",
                                     reason, "referenceId", "referenceType")
    VALUES (gen_random_uuid(), variant_id, location_id, 'OPENING', 7, 'Opening stock', gen_random_uuid(), 'OPENING'),
           (gen_random_uuid(), variant_id, location_id, 'SALE', -2, 'Branch sale', order_id, 'ORDER');
    INSERT INTO "InventoryBalance" (id, "variantId", "locationId", "onHand", "updatedAt")
    VALUES (gen_random_uuid(), variant_id, location_id, 5, now());
END $$;

DO $$
DECLARE
    branch_id uuid := (SELECT id FROM "Branch" WHERE code = 'DRILL-BRANCH');
    staff_id uuid := gen_random_uuid();
    customer_id uuid := gen_random_uuid();
    type_id uuid := gen_random_uuid();
    job_id uuid := gen_random_uuid();
    quote_id uuid;
    revision_no integer;
BEGIN
    INSERT INTO "User" (id, email, name, "passwordHash", active, "branchId")
    VALUES (staff_id, 'drill@example.invalid', 'Synthetic staff', 'no-login', false, branch_id);
    INSERT INTO "Customer" (id, name, phone)
    VALUES (customer_id, 'Synthetic customer', 'drill-only');
    INSERT INTO "ServiceType" (id, name) VALUES (type_id, 'Synthetic service');
    INSERT INTO "ServiceJob" (id, "jobNumber", "branchId", "customerId", "serviceTypeId",
        "itemDescription", "conditionOnIntake", instructions, "collectorName", "tokenHash",
        status, "quotedTotal", "approvedTotal", "amountPaid", "createdAt")
    VALUES (job_id, 'DRILL-JOB', branch_id, customer_id, type_id, 'Synthetic item', 'New',
        'Synthetic job', 'Synthetic collector', repeat('0', 64), 'COMPLETED', 120, 120, 120, '2026-10-30 10:00+03');
    FOR revision_no IN 1..2 LOOP
        quote_id := gen_random_uuid();
        INSERT INTO "JobQuote" (id, "jobId", revision, scope, total, deposit, currency, "actorId", "createdAt")
        VALUES (quote_id, job_id, revision_no, 'Synthetic quote', 60 * revision_no, 20, 'KES', staff_id,
                timestamptz '2026-10-30 10:00+03' + revision_no * interval '1 hour');
        INSERT INTO "QuoteLine" (id, "quoteId", description, quantity, "unitPrice", currency)
        VALUES (gen_random_uuid(), quote_id, 'Synthetic labour', revision_no, 60, 'KES');
        INSERT INTO "CustomerApproval" (id, "quoteId", decision, "createdAt")
        VALUES (gen_random_uuid(), quote_id, CASE WHEN revision_no = 1 THEN 'REJECTED' ELSE 'APPROVED' END,
                timestamptz '2026-10-30 10:30+03' + revision_no * interval '1 hour');
    END LOOP;
    INSERT INTO "JobSettlement" (id, "jobId", amount, currency, reference, "actorId", "createdAt")
    VALUES (gen_random_uuid(), job_id, 20, 'KES', 'DRILL-DEPOSIT', staff_id, '2026-11-01 12:00+03'),
           (gen_random_uuid(), job_id, 100, 'KES', 'DRILL-FINAL', staff_id, '2026-11-02 12:00+03');
    INSERT INTO "JobHandover" (id, "jobId", "collectorName", "verificationMethod", acknowledgement, "actorId", "createdAt")
    VALUES (gen_random_uuid(), job_id, 'Synthetic collector', 'DRILL', 'Synthetic handover', staff_id, '2026-11-02 12:30+03');
END $$;

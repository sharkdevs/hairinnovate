BEGIN;
-- Existing staff evidence remains untouched. A customer can record only their own
-- marketing decision, never a staff, service-intake or transactional decision.
ALTER TABLE "CustomerConsent"
  ALTER COLUMN "actorId" DROP NOT NULL,
  ADD COLUMN "buyerActorId" UUID,
  ADD CONSTRAINT "CustomerConsent_buyerActorId_fkey" FOREIGN KEY ("buyerActorId")
    REFERENCES "Customer"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT consent_actor CHECK (
    ("actorId" IS NOT NULL AND "buyerActorId" IS NULL)
    OR ("actorId" IS NULL AND "buyerActorId" IS NOT NULL
        AND "buyerActorId" = "customerId" AND purpose = 'MARKETING'
        AND channel IN ('SMS', 'WHATSAPP', 'EMAIL'))
  );
COMMIT;

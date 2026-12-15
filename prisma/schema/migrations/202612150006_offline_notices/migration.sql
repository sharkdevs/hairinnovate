-- Historical SIMULATED rows have neither trustworthy branch provenance nor a delivery grant.
-- Leave them terminal; never turn a historical simulation into a new request.
ALTER TABLE "Notification"
  ALTER COLUMN "actorId" DROP NOT NULL,
  ADD COLUMN "branchId" UUID REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD COLUMN "consentId" UUID REFERENCES "CustomerConsent"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD COLUMN "sourceEventId" UUID REFERENCES "OutboxEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "nextAttemptAt" TIMESTAMPTZ(3),
  ADD COLUMN "reasonCode" VARCHAR(40),
  ADD CONSTRAINT "notice_attempt_bound" CHECK ("attempts" BETWEEN 0 AND 3),
  ADD CONSTRAINT "notice_delivery_state" CHECK (
    status = 'SIMULATED' OR (
      status IN ('QUEUED', 'RETRY', 'RECORDED_OFFLINE', 'SUPPRESSED', 'FAILED')
      AND "branchId" IS NOT NULL AND "consentId" IS NOT NULL
      AND (status IN ('QUEUED', 'RETRY')) = ("nextAttemptAt" IS NOT NULL)
    )
  );
CREATE UNIQUE INDEX "Notification_sourceEventId_key" ON "Notification"("sourceEventId");
CREATE INDEX "Notification_branchId_status_createdAt_idx" ON "Notification"("branchId", "status", "createdAt");
CREATE INDEX "OutboxEvent_type_processedAt_createdAt_idx" ON "OutboxEvent"("type", "processedAt", "createdAt");

CREATE TABLE "OfflineNoticeReceipt" (
  "notificationId" UUID NOT NULL PRIMARY KEY REFERENCES "Notification"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TRIGGER immutable_history BEFORE UPDATE OR DELETE ON "OfflineNoticeReceipt"
  FOR EACH ROW EXECUTE FUNCTION hair_reject_history_rewrite();

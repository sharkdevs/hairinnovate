-- CreateTable
CREATE TABLE "ResearchLead" (
    "id" UUID NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "sourceKey" VARCHAR(120) NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "observations" JSONB NOT NULL,
    "productId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResearchLead_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ResearchLead_productId_key" ON "ResearchLead"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "ResearchLead_kind_sourceKey_key" ON "ResearchLead"("kind", "sourceKey");

-- AddForeignKey
ALTER TABLE "ResearchLead" ADD CONSTRAINT "ResearchLead_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;

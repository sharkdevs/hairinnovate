-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "campaignContent" VARCHAR(80),
ADD COLUMN     "campaignTerm" VARCHAR(80),
ADD COLUMN     "landingPage" VARCHAR(24),
ADD COLUMN     "referralDomain" VARCHAR(120);

-- Landing context is a conservative route label and a bare host, never a URL or query.
ALTER TABLE "Order"
  ADD CONSTRAINT "campaign_landing_page" CHECK (
    "landingPage" IN ('home', 'catalogue', 'product', 'services', 'contact')
  ),
  ADD CONSTRAINT "campaign_referral_domain" CHECK (
    "referralDomain" ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$'
  );

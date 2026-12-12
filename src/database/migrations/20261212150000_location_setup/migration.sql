-- Launch of a location and dismissed setup recommendations (crm-frontend docs/onboarding-plan.md).
CREATE TYPE "SetupRecommendation" AS ENUM ('SMS_REMINDERS', 'CLIENT_IMPORT', 'TEAM_ACCESS', 'PRODUCTS', 'LOYALTY', 'PAYROLL');

CREATE TABLE "LocationLaunch" (
    "locationId" TEXT NOT NULL,
    "launchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LocationLaunch_pkey" PRIMARY KEY ("locationId")
);

CREATE TABLE "SetupDismissal" (
    "id" TEXT NOT NULL,
    "brandId" TEXT NOT NULL,
    "locationId" TEXT,
    "recommendation" "SetupRecommendation" NOT NULL,
    "dismissedById" TEXT,
    "dismissedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SetupDismissal_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SetupDismissal_brandId_idx" ON "SetupDismissal"("brandId");
CREATE INDEX "SetupDismissal_locationId_idx" ON "SetupDismissal"("locationId");

-- One dismissal per brand recommendation and one per location recommendation.
CREATE UNIQUE INDEX "SetupDismissal_brand_key" ON "SetupDismissal"("brandId", "recommendation") WHERE "locationId" IS NULL;
CREATE UNIQUE INDEX "SetupDismissal_location_key" ON "SetupDismissal"("locationId", "recommendation") WHERE "locationId" IS NOT NULL;

ALTER TABLE "LocationLaunch" ADD CONSTRAINT "LocationLaunch_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SetupDismissal" ADD CONSTRAINT "SetupDismissal_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SetupDismissal" ADD CONSTRAINT "SetupDismissal_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

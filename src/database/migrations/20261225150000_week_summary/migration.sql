-- AlterTable
ALTER TABLE "StaffNotificationSettings" ADD COLUMN "weekSummary" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "WeekSummaryRun" (
    "brandId" TEXT NOT NULL,
    "monday" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WeekSummaryRun_pkey" PRIMARY KEY ("brandId","monday")
);

-- CreateIndex
CREATE INDEX "WeekSummaryRun_createdAt_idx" ON "WeekSummaryRun"("createdAt");

-- AddForeignKey
ALTER TABLE "WeekSummaryRun" ADD CONSTRAINT "WeekSummaryRun_brandId_fkey" FOREIGN KEY ("brandId") REFERENCES "Brand"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Rates of the pay scheme for group sessions and the rows they earn (docs/companies-groups-tech.md, 2.4).

-- AlterTable
ALTER TABLE "StaffCompensationPlan" ADD COLUMN "groupSessionRate" DECIMAL(10,2),
ADD COLUMN "groupAttendeeRate" DECIMAL(10,2);

-- AlterTable
ALTER TABLE "StaffEarning" ADD COLUMN "groupSessionId" TEXT;

-- AlterTable
ALTER TABLE "PayrollResult" ADD COLUMN "groupSessionTotal" DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "PayrollResult" ALTER COLUMN "groupSessionTotal" DROP DEFAULT;

-- CreateIndex
CREATE INDEX "StaffEarning_groupSessionId_idx" ON "StaffEarning"("groupSessionId");

-- AddForeignKey
ALTER TABLE "StaffEarning" ADD CONSTRAINT "StaffEarning_groupSessionId_fkey" FOREIGN KEY ("groupSessionId") REFERENCES "GroupSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Raw SQL, so not in schema.prisma: every row the payroll sync writes names its source line.
ALTER TABLE "StaffEarning" DROP CONSTRAINT "StaffEarning_lineKey_check";
ALTER TABLE "StaffEarning" ADD CONSTRAINT "StaffEarning_lineKey_check"
  CHECK ("source" NOT IN ('BOOKING', 'PRODUCT_SALE', 'LOYALTY_SALE', 'GROUP_SESSION') OR "lineKey" IS NOT NULL);

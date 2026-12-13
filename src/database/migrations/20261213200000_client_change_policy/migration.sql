-- Guest changes of a booking (crm-frontend docs/booking-success-redesign-plan.md, «Срок изменений»):
-- whether guests move and cancel online, and how long before the visit that closes.

-- AlterTable
ALTER TABLE "Location" ADD COLUMN     "clientChangesEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "clientChangeNoticeMinutes" INTEGER NOT NULL DEFAULT 0;

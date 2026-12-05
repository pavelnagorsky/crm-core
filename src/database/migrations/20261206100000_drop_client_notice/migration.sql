-- The client notice window leaves Booking for client-notifications (docs/refactoring-plan.md, D11, M4).
-- Pending notices of the old columns are dropped: no production yet, stage may lose them.

DROP INDEX IF EXISTS "Booking_clientNoticeAt_idx";

ALTER TABLE "Booking"
  DROP COLUMN "clientNoticeAt",
  DROP COLUMN "clientNoticeType",
  DROP COLUMN "clientNoticeFromStartAt",
  DROP COLUMN "clientNoticeFromTotal";

DROP TYPE "ClientNoticeType";

-- One pending notice per booking; a delayed event `client-notifications.booking-notice-due` sends it.
CREATE TYPE "BookingClientNoticeType" AS ENUM ('CREATED', 'RESCHEDULED', 'CANCELLED');

CREATE TABLE "BookingClientNotice" (
    "bookingId" TEXT NOT NULL,
    "type" "BookingClientNoticeType" NOT NULL,
    "sendAt" TIMESTAMP(3) NOT NULL,
    "fromStartAt" TIMESTAMP(3),
    "fromTotal" DECIMAL(10,2),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookingClientNotice_pkey" PRIMARY KEY ("bookingId")
);

ALTER TABLE "BookingClientNotice" ADD CONSTRAINT "BookingClientNotice_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

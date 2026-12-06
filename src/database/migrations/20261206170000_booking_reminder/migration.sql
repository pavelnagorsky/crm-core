-- The next SMS reminder of a booking (docs/refactoring-plan.md, Ф8): a delayed event
-- `client-notifications.booking-reminder-due` sends it. Rows of future bookings are filled on start
-- by client-notifications; the minute cron is gone.
CREATE TABLE "BookingReminder" (
    "bookingId" TEXT NOT NULL,
    "sendAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BookingReminder_pkey" PRIMARY KEY ("bookingId")
);

ALTER TABLE "BookingReminder" ADD CONSTRAINT "BookingReminder_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

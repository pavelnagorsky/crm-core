-- Funnel steps of the booking page (A15): a service picked, a time picked.
ALTER TABLE "BookingTrafficStat" ADD COLUMN "serviceSelects" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "BookingTrafficStat" ADD COLUMN "slotSelects" INTEGER NOT NULL DEFAULT 0;

-- Network of locations in the booking channels and the own button (docs/booking-network-api.md): the scope of a booking
-- page and the widget without a button. They go in their own migration: a value added in a transaction cannot be used
-- in it.

-- CreateEnum
CREATE TYPE "BookingPageScope" AS ENUM ('LOCATION', 'NETWORK');

-- AlterEnum
ALTER TYPE "BookingWidgetTrigger" ADD VALUE 'NONE';

-- Companies (docs/booking-party-api.md): several people in one booking, a line per person.
ALTER TABLE "Booking" ADD COLUMN "partySize" SMALLINT NOT NULL DEFAULT 1;
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_partySize_check" CHECK ("partySize" BETWEEN 1 AND 50);
ALTER TABLE "Booking" DROP COLUMN "executionMode";

ALTER TABLE "BookingItem" ADD COLUMN "clientShare" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "Service" ADD COLUMN "maxPartySize" SMALLINT;
ALTER TABLE "Service" ADD CONSTRAINT "Service_maxPartySize_check" CHECK ("maxPartySize" BETWEEN 2 AND 20);

ALTER TABLE "ServiceBundle" ADD COLUMN "people" SMALLINT;
ALTER TABLE "ServiceBundle" ADD CONSTRAINT "ServiceBundle_people_check" CHECK ("people" BETWEEN 2 AND 10);

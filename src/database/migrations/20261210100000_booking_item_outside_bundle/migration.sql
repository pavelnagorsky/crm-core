-- A service added to a bundle visit is priced on its own (docs/booking-redesign-api.md, P2).
ALTER TABLE "BookingItem" ADD COLUMN "outsideBundle" BOOLEAN NOT NULL DEFAULT false;

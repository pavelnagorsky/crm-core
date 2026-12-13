-- «Кто порекомендовал» of a booking (docs/loyalty-stage2-api.md, section 7).
ALTER TABLE "Booking" ADD COLUMN "referredById" TEXT;

CREATE INDEX "Booking_referredById_idx" ON "Booking"("referredById");

ALTER TABLE "Booking" ADD CONSTRAINT "Booking_referredById_fkey" FOREIGN KEY ("referredById") REFERENCES "Client"("id") ON DELETE SET NULL ON UPDATE CASCADE;

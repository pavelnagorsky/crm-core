-- Former booking addresses lead to the current ones (docs/booking-network-api.md, 4.6): a former page slug leads to
-- the page, a former branch slug of a brand leads to the location. Rows point at the entity, never at a slug, so a
-- chain of renames needs no chain of rows. Taking the slug again removes the row; deleting the entity cascades.

-- CreateTable
CREATE TABLE "BookingPageSlugRedirect" (
    "oldSlug" VARCHAR(48) NOT NULL,
    "bookingPageId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookingPageSlugRedirect_pkey" PRIMARY KEY ("oldSlug")
);

-- CreateTable
CREATE TABLE "LocationBookingSlugRedirect" (
    "brandId" TEXT NOT NULL,
    "oldSlug" VARCHAR(48) NOT NULL,
    "locationId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LocationBookingSlugRedirect_pkey" PRIMARY KEY ("brandId","oldSlug")
);

-- CreateIndex
CREATE INDEX "BookingPageSlugRedirect_bookingPageId_idx" ON "BookingPageSlugRedirect"("bookingPageId");

-- CreateIndex
CREATE INDEX "LocationBookingSlugRedirect_locationId_idx" ON "LocationBookingSlugRedirect"("locationId");

-- AddForeignKey
ALTER TABLE "BookingPageSlugRedirect" ADD CONSTRAINT "BookingPageSlugRedirect_bookingPageId_fkey" FOREIGN KEY ("bookingPageId") REFERENCES "BookingPage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LocationBookingSlugRedirect" ADD CONSTRAINT "LocationBookingSlugRedirect_locationId_fkey" FOREIGN KEY ("locationId") REFERENCES "Location"("id") ON DELETE CASCADE ON UPDATE CASCADE;

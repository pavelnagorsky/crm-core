-- Client acquisition becomes a projection of the client's bookings (docs/refactoring-plan.md, D9, M3b; B4).

-- The client's source is the first booking's and follows it; false once staff set it on the profile.
ALTER TABLE "Client" ADD COLUMN "acquisitionSourceFromBooking" BOOLEAN NOT NULL DEFAULT false;

-- A source equal to the source of the acquisition booking came from that booking.
UPDATE "Client" c
SET "acquisitionSourceFromBooking" = true
FROM "Booking" b
WHERE b."id" = c."acquisitionBookingId"
  AND c."acquisitionSource" IS NOT DISTINCT FROM b."trafficSource"
  AND c."acquisitionSourceDetail" IS NOT DISTINCT FROM b."trafficSourceDetail";

-- Recompute, as the clients.acquisition subscriber does: the first booking is the earliest one not
-- deleted (by creation); imported clients are skipped. Fixes deleted and moved first bookings (B4).
-- Idempotent: a second run changes nothing.

-- 1. Clients whose acquisition booking is not their first one any more lose it, and the source
--    that came from it.
WITH first AS (
  SELECT DISTINCT ON (b."clientId") b."clientId", b."id"
  FROM "Booking" b
  WHERE b."deletedAt" IS NULL AND b."clientId" IS NOT NULL
  ORDER BY b."clientId", b."createdAt", b."id"
)
UPDATE "Client" c
SET "acquisitionBookingId" = NULL,
    "acquiredAt" = NULL,
    "acquisitionSource" = CASE WHEN c."acquisitionSourceFromBooking" THEN NULL ELSE c."acquisitionSource" END,
    "acquisitionSourceDetail" = CASE WHEN c."acquisitionSourceFromBooking" THEN NULL ELSE c."acquisitionSourceDetail" END,
    "acquisitionSourceFromBooking" = false
WHERE c."importedAt" IS NULL
  AND (c."acquisitionBookingId" IS NOT NULL OR c."acquiredAt" IS NOT NULL)
  AND c."acquisitionBookingId" IS DISTINCT FROM (
    SELECT f."id" FROM first f WHERE f."clientId" = c."id"
  );

-- 2. Every client with a booking is acquired by its first one. The booking's source is taken
--    unless staff set one on the profile.
WITH first AS (
  SELECT DISTINCT ON (b."clientId")
    b."clientId", b."id", b."createdAt", b."trafficSource", b."trafficSourceDetail"
  FROM "Booking" b
  WHERE b."deletedAt" IS NULL AND b."clientId" IS NOT NULL
  ORDER BY b."clientId", b."createdAt", b."id"
)
UPDATE "Client" c
SET "acquisitionBookingId" = f."id",
    "acquiredAt" = f."createdAt",
    "acquisitionSource" = CASE
      WHEN c."acquisitionSourceFromBooking" OR c."acquisitionSource" IS NULL THEN f."trafficSource"
      ELSE c."acquisitionSource" END,
    "acquisitionSourceDetail" = CASE
      WHEN c."acquisitionSourceFromBooking" OR c."acquisitionSource" IS NULL THEN f."trafficSourceDetail"
      ELSE c."acquisitionSourceDetail" END,
    "acquisitionSourceFromBooking" = c."acquisitionSourceFromBooking" OR c."acquisitionSource" IS NULL
FROM first f
WHERE f."clientId" = c."id"
  AND c."importedAt" IS NULL;

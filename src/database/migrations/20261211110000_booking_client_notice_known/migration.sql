-- BookingClientNotice keeps what the client knows and when to tell them more, not a prepared notice
-- (docs/client-notice-state-plan.md, parts 4.1 and 4.7).
ALTER TABLE "BookingClientNotice"
  ADD COLUMN "knownStatus" "BookingStatus",
  ADD COLUMN "knownStartAt" TIMESTAMP(3),
  ADD COLUMN "knownTotal" DECIMAL(10,2),
  ADD COLUMN "knownVersion" INTEGER,
  ADD COLUMN "dueAt" TIMESTAMP(3);

-- Notices of past or deleted bookings are of no use.
DELETE FROM "BookingClientNotice" n
USING "Booking" b
WHERE b."id" = n."bookingId" AND (b."startAt" <= now() OR b."deletedAt" IS NOT NULL);

-- Pending notices of future bookings: the client knew a confirmed booking at its first start.
UPDATE "BookingClientNotice" n
SET "dueAt" = n."sendAt",
    "knownStatus" = CASE n."type" WHEN 'CREATED' THEN NULL ELSE 'CONFIRMED'::"BookingStatus" END,
    "knownStartAt" = CASE n."type"
      WHEN 'CREATED' THEN NULL
      ELSE COALESCE(n."fromStartAt", b."startAt") END,
    "knownTotal" = CASE n."type"
      WHEN 'CREATED' THEN NULL
      ELSE COALESCE(n."fromTotal", (
        SELECT COALESCE(SUM(COALESCE(i."customPrice", i."chargedPrice")), 0)
        FROM "BookingItem" i WHERE i."bookingId" = b."id")) END,
    "knownVersion" = CASE n."type" WHEN 'CREATED' THEN NULL ELSE -1 END
FROM "Booking" b
WHERE b."id" = n."bookingId";

ALTER TABLE "BookingClientNotice"
  DROP COLUMN "type",
  DROP COLUMN "sendAt",
  DROP COLUMN "fromStartAt",
  DROP COLUMN "fromTotal";

-- Future bookings without a notice: the client knows them as they are.
INSERT INTO "BookingClientNotice" ("bookingId", "knownStatus", "knownStartAt", "knownTotal", "knownVersion", "updatedAt")
SELECT b."id", b."status", b."startAt",
  (SELECT COALESCE(SUM(COALESCE(i."customPrice", i."chargedPrice")), 0) FROM "BookingItem" i WHERE i."bookingId" = b."id"),
  0, now()
FROM "Booking" b
WHERE b."startAt" > now() AND b."deletedAt" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "BookingClientNotice" n WHERE n."bookingId" = b."id");

-- P1: who decided a cancellation, and the status path of a visit.
CREATE TYPE "CancellationInitiator" AS ENUM ('CLIENT', 'SALON');

ALTER TABLE "Booking" ADD COLUMN "cancellationInitiator" "CancellationInitiator";

UPDATE "Booking"
SET "cancellationInitiator" = CASE "cancelledBy"
    WHEN 'CLIENT' THEN 'CLIENT'::"CancellationInitiator"
    ELSE 'SALON'::"CancellationInitiator"
END
WHERE "cancelledBy" IS NOT NULL;

CREATE TABLE "BookingStatusStep" (
    "id" TEXT NOT NULL,
    "bookingId" TEXT NOT NULL,
    "status" "BookingStatus" NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorName" VARCHAR(200),
    "actorRole" "AuditActorRole" NOT NULL,
    "automatic" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "BookingStatusStep_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "BookingStatusStep_bookingId_at_idx" ON "BookingStatusStep"("bookingId", "at");

ALTER TABLE "BookingStatusStep"
    ADD CONSTRAINT "BookingStatusStep_bookingId_fkey"
    FOREIGN KEY ("bookingId") REFERENCES "Booking"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill from the journal: creation, status changes and cancellations.
-- The status of an old creation entry without one is the "from" of the first change after it,
-- else the current status (a cancelled visit counts as confirmed before it).
INSERT INTO "BookingStatusStep" ("id", "bookingId", "status", "at", "actorName", "actorRole", "automatic")
SELECT gen_random_uuid()::TEXT,
       a."entityId",
       CASE a."eventType"
           WHEN 'BOOKING_CANCELLED' THEN 'CANCELLED'::"BookingStatus"
           WHEN 'BOOKING_STATUS_CHANGED' THEN (a."payload"->>'to')::"BookingStatus"
           ELSE COALESCE(
               (a."payload"->>'status')::"BookingStatus",
               (
                   SELECT (c."payload"->>'from')::"BookingStatus"
                   FROM "AuditLog" c
                   WHERE c."entityType" = 'BOOKING'
                     AND c."entityId" = a."entityId"
                     AND c."eventType" = 'BOOKING_STATUS_CHANGED'
                     AND c."payload" ? 'from'
                   ORDER BY c."occurredAt", c."id"
                   LIMIT 1
               ),
               CASE WHEN b."status" = 'CANCELLED' THEN 'CONFIRMED'::"BookingStatus" ELSE b."status" END
           )
       END,
       a."occurredAt",
       CASE WHEN a."actorRole" = 'SYSTEM' THEN NULL ELSE LEFT(a."actorName", 200) END,
       a."actorRole",
       a."actorRole" = 'SYSTEM'
FROM "AuditLog" a
JOIN "Booking" b ON b."id" = a."entityId"
WHERE a."entityType" = 'BOOKING'
  AND (
      a."eventType" IN ('BOOKING_CREATED', 'BOOKING_CANCELLED')
      OR (a."eventType" = 'BOOKING_STATUS_CHANGED' AND a."payload" ? 'to')
  );

-- A visit without a creation entry starts at its creation time.
INSERT INTO "BookingStatusStep" ("id", "bookingId", "status", "at", "actorName", "actorRole", "automatic")
SELECT gen_random_uuid()::TEXT,
       b."id",
       CASE WHEN b."status" = 'CANCELLED' THEN 'CONFIRMED'::"BookingStatus" ELSE b."status" END,
       b."createdAt",
       CASE
           WHEN b."channel" = 'MANUAL' THEN NULL
           ELSE NULLIF(LEFT(TRIM(b."clientFirstName" || ' ' || b."clientLastName"), 200), '')
       END,
       CASE WHEN b."channel" = 'MANUAL' THEN 'UNKNOWN'::"AuditActorRole" ELSE 'CLIENT'::"AuditActorRole" END,
       false
FROM "Booking" b
WHERE NOT EXISTS (
    SELECT 1 FROM "AuditLog" a
    WHERE a."entityType" = 'BOOKING'
      AND a."entityId" = b."id"
      AND a."eventType" = 'BOOKING_CREATED'
);

-- A cancelled visit without a cancellation entry ends at its cancellation time.
INSERT INTO "BookingStatusStep" ("id", "bookingId", "status", "at", "actorName", "actorRole", "automatic")
SELECT gen_random_uuid()::TEXT,
       b."id",
       'CANCELLED'::"BookingStatus",
       b."cancelledAt",
       CASE
           WHEN b."cancelledBy" = 'CLIENT'
               THEN NULLIF(LEFT(TRIM(b."clientFirstName" || ' ' || b."clientLastName"), 200), '')
           ELSE NULL
       END,
       CASE WHEN b."cancelledBy" = 'CLIENT' THEN 'CLIENT'::"AuditActorRole" ELSE 'UNKNOWN'::"AuditActorRole" END,
       false
FROM "Booking" b
WHERE b."status" = 'CANCELLED'
  AND b."cancelledAt" IS NOT NULL
  AND NOT EXISTS (
      SELECT 1 FROM "AuditLog" a
      WHERE a."entityType" = 'BOOKING'
        AND a."entityId" = b."id"
        AND a."eventType" = 'BOOKING_CANCELLED'
  );

-- A6: who created a visit in the cabinet. Null online and where nothing is known (counts as an administrator).
ALTER TABLE "Booking" ADD COLUMN "createdByUserId" TEXT;
ALTER TABLE "Booking" ADD COLUMN "createdByStaffId" TEXT;

-- Old visits: the author of the creation entry in the journal, when it was a user.
WITH creators AS (
    SELECT DISTINCT ON (a."entityId")
           a."entityId" AS "bookingId",
           a."actorId"
    FROM "AuditLog" a
    WHERE a."entityType" = 'BOOKING'
      AND a."eventType" = 'BOOKING_CREATED'
      AND a."actorId" IS NOT NULL
      AND a."actorRole" IN ('STAFF', 'OWNER', 'SUPPORT')
    ORDER BY a."entityId", a."occurredAt", a."id"
)
UPDATE "Booking" b
SET "createdByUserId" = c."actorId"
FROM creators c
WHERE c."bookingId" = b."id"
  AND b."channel" = 'MANUAL';

-- Their staff profile in the location of the visit.
UPDATE "Booking" b
SET "createdByStaffId" = s."id"
FROM "Staff" s
WHERE b."createdByUserId" IS NOT NULL
  AND s."userId" = b."createdByUserId"
  AND s."locationId" = b."locationId";

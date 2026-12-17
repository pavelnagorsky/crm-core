-- Stages of a visit (docs/booking-stages-api.md) replace the booking execution mode.
ALTER TABLE "BookingItem" ADD COLUMN "stage" SMALLINT NOT NULL DEFAULT 0;

-- PARALLEL: every line in stage 0. SEQUENTIAL: dense rank by the stored start, the source of
-- truth after edits and a custom end; lines with the same start share a stage.
UPDATE "BookingItem" AS item
SET "stage" = ranked.stage
FROM (
  SELECT bi."id", (DENSE_RANK() OVER (PARTITION BY bi."bookingId" ORDER BY bi."startAt") - 1) AS stage
  FROM "BookingItem" bi
  JOIN "Booking" b ON b."id" = bi."bookingId"
  WHERE b."executionMode" = 'SEQUENTIAL'
) AS ranked
WHERE item."id" = ranked."id";

-- The data must fit the stage rule, or nothing is applied.
DO $$
DECLARE
  broken TEXT;
BEGIN
  SELECT string_agg(DISTINCT "bookingId", ', ') INTO broken
  FROM (
    -- A line of stage k + 1 starts before the latest end of stage k.
    SELECT next."bookingId"
    FROM "BookingItem" next
    JOIN "BookingItem" prev
      ON prev."bookingId" = next."bookingId" AND prev."stage" = next."stage" - 1
    WHERE next."startAt" < prev."endAt"
    UNION
    -- Two lines of one stage with the same staff member.
    SELECT "bookingId"
    FROM "BookingItem"
    GROUP BY "bookingId", "stage", "staffId"
    HAVING COUNT(*) > 1
    UNION
    -- Lines of one stage that do not start together (a PARALLEL visit with moved times).
    SELECT "bookingId"
    FROM "BookingItem"
    GROUP BY "bookingId", "stage"
    HAVING COUNT(DISTINCT "startAt") > 1
  ) AS problems;
  IF broken IS NOT NULL THEN
    RAISE EXCEPTION 'Bookings that do not fit the stage rule: %', broken;
  END IF;
END $$;

ALTER TABLE "BookingItem" ALTER COLUMN "stage" DROP DEFAULT;
ALTER TABLE "BookingItem" ADD CONSTRAINT "BookingItem_stage_check" CHECK ("stage" >= 0);

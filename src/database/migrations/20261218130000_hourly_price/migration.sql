-- Hourly price (docs/resources-rental-tech.md, 2 and 5): a service lasts a fixed time or one chosen on a grid.
CREATE TYPE "DurationMode" AS ENUM ('FIXED', 'RANGE');

ALTER TABLE "Service"
  ADD COLUMN "durationMode" "DurationMode" NOT NULL DEFAULT 'FIXED',
  ADD COLUMN "durationMinMinutes" SMALLINT,
  ADD COLUMN "durationMaxMinutes" SMALLINT,
  ADD COLUMN "durationStepMinutes" SMALLINT;
ALTER TABLE "Service" ALTER COLUMN "durationMode" DROP DEFAULT;

ALTER TABLE "Service" ADD CONSTRAINT "Service_duration_range_check" CHECK (
  ("durationMode" = 'FIXED'
    AND "durationMinMinutes" IS NULL AND "durationMaxMinutes" IS NULL AND "durationStepMinutes" IS NULL)
  OR ("durationMode" = 'RANGE'
    AND "durationMinMinutes" IS NOT NULL AND "durationMaxMinutes" IS NOT NULL AND "durationStepMinutes" IS NOT NULL
    AND "durationMinMinutes" > 0 AND "durationMinMinutes" % 5 = 0
    AND "durationMaxMinutes" <= 1440
    AND "durationStepMinutes" IN (15, 30, 60)
    AND "durationMinMinutes" <= "durationMinutes" AND "durationMinutes" <= "durationMaxMinutes"
    AND ("durationMinutes" - "durationMinMinutes") % "durationStepMinutes" = 0
    AND ("durationMaxMinutes" - "durationMinMinutes") % "durationStepMinutes" = 0)
);

-- The duration mode never changes: «55,00» stays a price per visit or per hour for good.
CREATE FUNCTION "service_duration_mode_locked"() RETURNS trigger AS $$
BEGIN
  IF NEW."durationMode" IS DISTINCT FROM OLD."durationMode" THEN
    RAISE EXCEPTION 'Service.durationMode never changes' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "Service_durationMode_locked" BEFORE UPDATE OF "durationMode" ON "Service"
  FOR EACH ROW EXECUTE FUNCTION "service_duration_mode_locked"();

ALTER TABLE "PriceRule" ADD COLUMN "minDurationMinutes" SMALLINT;
ALTER TABLE "PriceRule" ADD CONSTRAINT "PriceRule_min_duration_check" CHECK (
  "minDurationMinutes" IS NULL OR ("kind" = 'PROMOTION' AND "minDurationMinutes" > 0)
);

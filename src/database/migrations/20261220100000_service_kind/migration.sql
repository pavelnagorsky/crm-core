-- Group services (docs/companies-groups-tech.md, 2.2): visits by appointment or classes by a schedule.
CREATE TYPE "ServiceKind" AS ENUM ('INDIVIDUAL', 'GROUP');

ALTER TABLE "Service"
  ADD COLUMN "kind" "ServiceKind" NOT NULL DEFAULT 'INDIVIDUAL',
  ADD COLUMN "groupSeats" SMALLINT,
  ADD COLUMN "seatsPerBooking" SMALLINT;

-- A group service: a person leads it, one length, its own seats, no company or resource guests.
ALTER TABLE "Service" ADD CONSTRAINT "Service_group_check" CHECK (
  ("kind" = 'INDIVIDUAL' AND "groupSeats" IS NULL AND "seatsPerBooking" IS NULL)
  OR ("kind" = 'GROUP'
    AND "performerKind" = 'PERSON'
    AND "durationMode" = 'FIXED'
    AND "maxPartySize" IS NULL
    AND "peopleMax" IS NULL
    AND "groupSeats" IS NOT NULL AND "groupSeats" BETWEEN 1 AND 200
    AND "seatsPerBooking" IS NOT NULL AND "seatsPerBooking" BETWEEN 1 AND 20)
);

-- The kind never changes: bookings of a group service belong to sessions.
CREATE FUNCTION "service_kind_locked"() RETURNS trigger AS $$
BEGIN
  IF NEW."kind" IS DISTINCT FROM OLD."kind" THEN
    RAISE EXCEPTION 'Service.kind never changes' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "Service_kind_locked" BEFORE UPDATE OF "kind" ON "Service"
  FOR EACH ROW EXECUTE FUNCTION "service_kind_locked"();

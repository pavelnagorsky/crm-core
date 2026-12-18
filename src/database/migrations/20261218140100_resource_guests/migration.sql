-- Guests on a resource and several resources in one booking (docs/resources-rental-tech.md, 6 and 8.5).
ALTER TABLE "Service"
  ADD COLUMN "peopleMax" SMALLINT,
  ADD COLUMN "peopleIncluded" SMALLINT,
  ADD COLUMN "extraPersonPrice" DECIMAL(10, 2);

ALTER TABLE "Service" ADD CONSTRAINT "Service_people_check" CHECK (
  ("peopleMax" IS NULL AND "peopleIncluded" IS NULL AND "extraPersonPrice" IS NULL)
  OR ("performerKind" = 'RESOURCE'
    AND "peopleMax" BETWEEN 2 AND 50
    AND ("peopleIncluded" IS NULL OR "peopleIncluded" BETWEEN 1 AND "peopleMax")
    AND ("extraPersonPrice" IS NULL OR "extraPersonPrice" >= 0)
    AND (COALESCE("peopleIncluded", "peopleMax") = "peopleMax" OR "extraPersonPrice" IS NOT NULL))
);
-- One counter per service: several resources or guests on one, never both.
ALTER TABLE "Service" ADD CONSTRAINT "Service_party_mode_check" CHECK (
  NOT (COALESCE("maxPartySize", 1) > 1 AND COALESCE("peopleMax", 1) > 1)
);

ALTER TABLE "BookingItem" ADD COLUMN "people" SMALLINT NOT NULL DEFAULT 1;
ALTER TABLE "BookingItem" ADD CONSTRAINT "BookingItem_people_check" CHECK ("people" >= 1);

ALTER TABLE "BookingPage" ADD COLUMN "showResources" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "BookingWidget" ADD COLUMN "showResources" BOOLEAN NOT NULL DEFAULT false;
